-- =============================================================================
-- WorkloadIQ — complete database setup for a NEW Supabase project
--
-- How to run:
--   Supabase dashboard → SQL Editor → New query → paste this whole file → Run.
--   Run it ONCE, on an empty project. It creates every table, the Row Level
--   Security policies, functions, triggers and plan limits the app needs.
--
-- This file is all the files in supabase/migrations/ joined in order. If you
-- already ran an older setup.sql, run only the newer migration files instead
-- (each one is safe to run on an existing database).
-- If you use the Supabase CLI instead, run `npx supabase db push` and skip this.
-- Regenerate with: npm run db:bundle
-- =============================================================================


-- ---------------------------------------------------------------------------
-- 20261218000001_schema.sql
-- ---------------------------------------------------------------------------

-- =============================================================================
-- WorkloadIQ — core schema
-- Every business table carries company_id. Cross-table references use composite
-- foreign keys (id, company_id) so a row can never point at another company's data.
-- =============================================================================

-- ---------- Enums -----------------------------------------------------------
create type public.member_role as enum ('owner', 'admin', 'manager', 'employee');
create type public.task_status as enum ('not_started', 'in_progress', 'waiting', 'completed');
create type public.task_priority as enum ('low', 'medium', 'high', 'urgent');
create type public.project_status as enum ('planning', 'active', 'on_hold', 'completed', 'archived');
create type public.employee_status as enum ('active', 'inactive');

-- ---------- Shared trigger: updated_at --------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------- Shared trigger: company_id is immutable --------------------------
create or replace function public.prevent_company_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.company_id is distinct from old.company_id then
    raise exception 'company_id cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- ---------- Profiles (one per auth user) ------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  full_name text check (char_length(full_name) <= 120),
  avatar_url text check (char_length(avatar_url) <= 500),
  notification_prefs jsonb not null default jsonb_build_object(
    'task_assigned', true,
    'deadline', true,
    'overdue', true,
    'task_completed', true,
    'workload', true,
    'comment', true,
    'invitation', true,
    'email', false
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create a profile automatically for every new auth user.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Companies --------------------------------------------------------
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  company_size text check (company_size in ('1-10', '11-50', '51-200', '201-500', '501-1000', '1000+')),
  industry text check (char_length(industry) <= 80),
  employee_count integer check (employee_count between 0 and 1000000),
  timezone text not null default 'UTC' check (char_length(timezone) <= 64),
  is_demo boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger companies_updated_at before update on public.companies
  for each row execute function public.set_updated_at();

-- ---------- Company settings (workload engine configuration) -----------------
create table public.company_settings (
  company_id uuid primary key references public.companies (id) on delete cascade,
  -- Workload % at which each band begins. Below threshold_healthy = "Low".
  threshold_healthy integer not null default 50,
  threshold_high integer not null default 80,
  threshold_overloaded integer not null default 100,
  working_days smallint[] not null default '{1,2,3,4,5}', -- ISO weekday numbers, 1 = Monday
  default_weekly_hours numeric(5, 2) not null default 40 check (default_weekly_hours between 0 and 168),
  deadline_warning_days integer not null default 2 check (deadline_warning_days between 0 and 30),
  max_concurrent_tasks integer not null default 6 check (max_concurrent_tasks between 1 and 100),
  no_deadline_horizon_days integer not null default 10 check (no_deadline_horizon_days between 1 and 90),
  updated_at timestamptz not null default now(),
  constraint thresholds_ordered check (
    threshold_healthy > 0
    and threshold_healthy < threshold_high
    and threshold_high < threshold_overloaded
    and threshold_overloaded <= 300
  ),
  constraint working_days_valid check (
    cardinality(working_days) between 1 and 7
    and working_days <@ '{1,2,3,4,5,6,7}'::smallint[]
  )
);
create trigger company_settings_updated_at before update on public.company_settings
  for each row execute function public.set_updated_at();

-- ---------- Memberships (user ↔ company with role) ---------------------------
create table public.company_memberships (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.member_role not null default 'employee',
  created_at timestamptz not null default now(),
  unique (company_id, user_id)
);
create index company_memberships_user_idx on public.company_memberships (user_id);
create trigger company_memberships_company_lock before update on public.company_memberships
  for each row execute function public.prevent_company_change();

-- ---------- Departments ------------------------------------------------------
create table public.departments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  color text not null default '#6366f1' check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now(),
  unique (id, company_id)
);
create unique index departments_company_name_idx on public.departments (company_id, lower(name));
create trigger departments_company_lock before update on public.departments
  for each row execute function public.prevent_company_change();

-- Managers can be scoped to specific departments. A manager with no scope rows
-- manages every department in the company.
create table public.manager_scopes (
  company_id uuid not null references public.companies (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  department_id uuid not null,
  primary key (user_id, department_id),
  foreign key (department_id, company_id) references public.departments (id, company_id) on delete cascade
);
create index manager_scopes_company_idx on public.manager_scopes (company_id, user_id);

-- ---------- Employees --------------------------------------------------------
-- An employee is a person whose workload is tracked. They may or may not have a
-- login (user_id). Only work-related information is stored.
create table public.employees (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  full_name text not null check (char_length(btrim(full_name)) between 1 and 120),
  email text check (email is null or (char_length(email) <= 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  job_title text check (char_length(job_title) <= 120),
  department_id uuid,
  weekly_hours numeric(5, 2) not null default 40 check (weekly_hours between 0 and 168),
  status public.employee_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, company_id),
  foreign key (department_id, company_id)
    references public.departments (id, company_id) on delete set null (department_id)
);
create unique index employees_company_user_idx on public.employees (company_id, user_id) where user_id is not null;
create unique index employees_company_email_idx on public.employees (company_id, lower(email)) where email is not null;
create index employees_department_idx on public.employees (department_id);
create trigger employees_updated_at before update on public.employees
  for each row execute function public.set_updated_at();
create trigger employees_company_lock before update on public.employees
  for each row execute function public.prevent_company_change();

-- Individual availability: periods when an employee is unavailable (leave,
-- training, reduced schedule). Capacity on these working days is zero.
create table public.employee_time_off (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  employee_id uuid not null,
  start_date date not null,
  end_date date not null,
  note text check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  check (end_date >= start_date),
  check (end_date - start_date <= 366),
  foreign key (employee_id, company_id) references public.employees (id, company_id) on delete cascade
);
create index employee_time_off_employee_idx on public.employee_time_off (employee_id, start_date);
create trigger employee_time_off_company_lock before update on public.employee_time_off
  for each row execute function public.prevent_company_change();

-- ---------- Skills -----------------------------------------------------------
create table public.skills (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now(),
  unique (id, company_id)
);
create unique index skills_company_name_idx on public.skills (company_id, lower(name));

create table public.employee_skills (
  company_id uuid not null references public.companies (id) on delete cascade,
  employee_id uuid not null,
  skill_id uuid not null,
  primary key (employee_id, skill_id),
  foreign key (employee_id, company_id) references public.employees (id, company_id) on delete cascade,
  foreign key (skill_id, company_id) references public.skills (id, company_id) on delete cascade
);

-- ---------- Projects ---------------------------------------------------------
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text check (char_length(description) <= 2000),
  status public.project_status not null default 'active',
  department_id uuid,
  color text not null default '#4f46e5' check (color ~ '^#[0-9a-fA-F]{6}$'),
  start_date date,
  due_date date,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, company_id),
  check (due_date is null or start_date is null or due_date >= start_date),
  foreign key (department_id, company_id)
    references public.departments (id, company_id) on delete set null (department_id)
);
create index projects_company_idx on public.projects (company_id, status);
create trigger projects_updated_at before update on public.projects
  for each row execute function public.set_updated_at();
create trigger projects_company_lock before update on public.projects
  for each row execute function public.prevent_company_change();

-- ---------- Tasks ------------------------------------------------------------
-- "Overdue" is derived (due_date before today and not completed) rather than
-- stored, so it can never drift out of sync with the calendar.
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  project_id uuid,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  description text check (char_length(description) <= 5000),
  status public.task_status not null default 'not_started',
  priority public.task_priority not null default 'medium',
  estimated_hours numeric(7, 2) not null default 0 check (estimated_hours between 0 and 10000),
  actual_hours numeric(7, 2) check (actual_hours is null or actual_hours between 0 and 10000),
  progress smallint not null default 0 check (progress between 0 and 100),
  start_date date,
  due_date date,
  waiting_on_employee_id uuid,
  waiting_reason text check (char_length(waiting_reason) <= 300),
  created_by uuid references auth.users (id) on delete set null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, company_id),
  check (due_date is null or start_date is null or due_date >= start_date),
  foreign key (project_id, company_id)
    references public.projects (id, company_id) on delete set null (project_id),
  foreign key (waiting_on_employee_id, company_id)
    references public.employees (id, company_id) on delete set null (waiting_on_employee_id)
);
create index tasks_company_status_idx on public.tasks (company_id, status);
create index tasks_company_due_idx on public.tasks (company_id, due_date);
create index tasks_project_idx on public.tasks (project_id);
create index tasks_created_by_idx on public.tasks (created_by);
create trigger tasks_updated_at before update on public.tasks
  for each row execute function public.set_updated_at();
create trigger tasks_company_lock before update on public.tasks
  for each row execute function public.prevent_company_change();

create table public.task_assignments (
  company_id uuid not null references public.companies (id) on delete cascade,
  task_id uuid not null,
  employee_id uuid not null,
  assigned_by uuid references auth.users (id) on delete set null,
  assigned_at timestamptz not null default now(),
  primary key (task_id, employee_id),
  foreign key (task_id, company_id) references public.tasks (id, company_id) on delete cascade,
  foreign key (employee_id, company_id) references public.employees (id, company_id) on delete cascade
);
create index task_assignments_employee_idx on public.task_assignments (employee_id);
create index task_assignments_company_idx on public.task_assignments (company_id);

create table public.task_skills (
  company_id uuid not null references public.companies (id) on delete cascade,
  task_id uuid not null,
  skill_id uuid not null,
  primary key (task_id, skill_id),
  foreign key (task_id, company_id) references public.tasks (id, company_id) on delete cascade,
  foreign key (skill_id, company_id) references public.skills (id, company_id) on delete cascade
);

create table public.task_comments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  task_id uuid not null,
  author_id uuid references auth.users (id) on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  created_at timestamptz not null default now(),
  foreign key (task_id, company_id) references public.tasks (id, company_id) on delete cascade
);
create index task_comments_task_idx on public.task_comments (task_id, created_at);

-- ---------- Notifications ----------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  type text not null check (type in ('task_assigned', 'deadline', 'overdue', 'task_completed', 'workload', 'comment', 'invitation', 'system')),
  title text not null check (char_length(title) <= 200),
  body text check (char_length(body) <= 1000),
  link text check (char_length(link) <= 300),
  task_id uuid references public.tasks (id) on delete cascade,
  dedupe_key text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create unique index notifications_dedupe_idx on public.notifications (user_id, dedupe_key) where dedupe_key is not null;

-- ---------- Activity log -----------------------------------------------------
create table public.activity_log (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  actor_name text,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  summary text not null check (char_length(summary) <= 500),
  created_at timestamptz not null default now()
);
create index activity_log_company_idx on public.activity_log (company_id, created_at desc);

-- ---------- Workload history -------------------------------------------------
create table public.workload_snapshots (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  employee_id uuid not null,
  snapshot_date date not null,
  capacity_hours numeric(8, 2) not null check (capacity_hours >= 0),
  demand_hours numeric(8, 2) not null check (demand_hours >= 0),
  remaining_hours numeric(9, 2) not null check (remaining_hours >= 0),
  workload_pct numeric(7, 2) not null check (workload_pct >= 0),
  active_tasks integer not null default 0,
  overdue_tasks integer not null default 0,
  created_at timestamptz not null default now(),
  unique (employee_id, snapshot_date),
  foreign key (employee_id, company_id) references public.employees (id, company_id) on delete cascade
);
create index workload_snapshots_company_date_idx on public.workload_snapshots (company_id, snapshot_date);
create trigger workload_snapshots_company_lock before update on public.workload_snapshots
  for each row execute function public.prevent_company_change();

-- ---------- Invitations ------------------------------------------------------
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  email text not null check (char_length(email) <= 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role public.member_role not null default 'employee' check (role <> 'owner'),
  employee_id uuid,
  token_hash text not null unique check (char_length(token_hash) = 64),
  invited_by uuid references auth.users (id) on delete set null,
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (employee_id, company_id)
    references public.employees (id, company_id) on delete set null (employee_id)
);
create index invitations_company_idx on public.invitations (company_id);

-- ---------- Subscriptions ----------------------------------------------------
-- Written only by the server (service role) after verifying Stripe webhooks, and
-- by create_company() for the initial Free plan. Clients may read but never write.
create table public.subscriptions (
  company_id uuid primary key references public.companies (id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'starter', 'growth', 'business')),
  status text not null default 'active',
  seat_limit integer not null default 3 check (seat_limit >= 0),
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  stripe_price_id text,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  updated_at timestamptz not null default now()
);
create trigger subscriptions_updated_at before update on public.subscriptions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 20261218000002_security.sql
-- ---------------------------------------------------------------------------

-- =============================================================================
-- WorkloadIQ — Row Level Security
-- Isolation model: a user can only touch rows whose company_id belongs to a
-- company they are a member of; within a company, what they can do depends on
-- their role. These rules are enforced by Postgres, so they hold no matter
-- which client or API path is used.
-- =============================================================================

-- ---------- Role helper functions --------------------------------------------
-- SECURITY DEFINER so they can read memberships without recursive RLS checks.
-- They only ever answer questions about the *calling* user (auth.uid()).

create or replace function public.member_role(cid uuid)
returns public.member_role
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.company_memberships
  where company_id = cid and user_id = (select auth.uid());
$$;

create or replace function public.is_member(cid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.company_memberships
    where company_id = cid and user_id = (select auth.uid())
  );
$$;

create or replace function public.is_admin(cid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.member_role(cid) in ('owner', 'admin'), false);
$$;

create or replace function public.is_manager(cid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.member_role(cid) in ('owner', 'admin', 'manager'), false);
$$;

create or replace function public.is_owner(cid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.member_role(cid) = 'owner', false);
$$;

-- Can the caller manage people in this department? Admins: always. Managers: if
-- the department is in their scope, or if they have no scope rows (company-wide).
create or replace function public.can_manage_department(cid uuid, dept uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin(cid)
    or (
      public.member_role(cid) = 'manager'
      and (
        not exists (
          select 1 from public.manager_scopes
          where company_id = cid and user_id = (select auth.uid())
        )
        or exists (
          select 1 from public.manager_scopes
          where company_id = cid and user_id = (select auth.uid()) and department_id = dept
        )
      )
    );
$$;

-- Employee records linked to the caller's login (one per company at most).
create or replace function public.my_employee_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.employees where user_id = (select auth.uid());
$$;

-- Tasks the caller is assigned to.
create or replace function public.my_task_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select ta.task_id
  from public.task_assignments ta
  join public.employees e on e.id = ta.employee_id
  where e.user_id = (select auth.uid());
$$;

create or replace function public.can_view_task(tid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.tasks t
    where t.id = tid
      and (
        public.is_manager(t.company_id)
        or t.created_by = (select auth.uid())
        or t.id in (select public.my_task_ids())
      )
  );
$$;

-- Does the caller share at least one company with another user? (profile visibility)
create or replace function public.shares_company_with(other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.company_memberships a
    join public.company_memberships b on a.company_id = b.company_id
    where a.user_id = (select auth.uid()) and b.user_id = other
  );
$$;

-- ---------- Enable RLS on every table ----------------------------------------
alter table public.profiles enable row level security;
alter table public.companies enable row level security;
alter table public.company_settings enable row level security;
alter table public.company_memberships enable row level security;
alter table public.departments enable row level security;
alter table public.manager_scopes enable row level security;
alter table public.employees enable row level security;
alter table public.employee_time_off enable row level security;
alter table public.skills enable row level security;
alter table public.employee_skills enable row level security;
alter table public.projects enable row level security;
alter table public.tasks enable row level security;
alter table public.task_assignments enable row level security;
alter table public.task_skills enable row level security;
alter table public.task_comments enable row level security;
alter table public.notifications enable row level security;
alter table public.activity_log enable row level security;
alter table public.workload_snapshots enable row level security;
alter table public.invitations enable row level security;
alter table public.subscriptions enable row level security;

-- Anonymous visitors never read or write application tables directly.
revoke all on all tables in schema public from anon;

-- ---------- profiles ---------------------------------------------------------
create policy "profiles: read own or colleagues" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.shares_company_with(id));
create policy "profiles: update own" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- ---------- companies --------------------------------------------------------
-- Insert happens only through create_company() (security definer).
create policy "companies: members read" on public.companies
  for select to authenticated using (public.is_member(id));
create policy "companies: owner updates" on public.companies
  for update to authenticated using (public.is_owner(id)) with check (public.is_owner(id));
create policy "companies: owner deletes" on public.companies
  for delete to authenticated using (public.is_owner(id));
-- is_demo and created_by must not be changed by clients.
revoke update on public.companies from authenticated;
grant update (name, company_size, industry, employee_count, timezone) on public.companies to authenticated;

-- ---------- company_settings -------------------------------------------------
create policy "settings: members read" on public.company_settings
  for select to authenticated using (public.is_member(company_id));
create policy "settings: admins update" on public.company_settings
  for update to authenticated using (public.is_admin(company_id)) with check (public.is_admin(company_id));

-- ---------- company_memberships ----------------------------------------------
create policy "memberships: members read" on public.company_memberships
  for select to authenticated using (public.is_member(company_id));
create policy "memberships: admins update roles" on public.company_memberships
  for update to authenticated using (public.is_admin(company_id)) with check (public.is_admin(company_id));
create policy "memberships: admins remove or self leave" on public.company_memberships
  for delete to authenticated
  using (public.is_admin(company_id) or user_id = (select auth.uid()));
revoke update on public.company_memberships from authenticated;
grant update (role) on public.company_memberships to authenticated;

-- Role-change and removal guards (ownership is protected).
create or replace function public.guard_membership_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    return coalesce(new, old); -- service role / system maintenance
  end if;

  if tg_op = 'UPDATE' then
    if old.role = 'owner' and new.role <> 'owner' then
      raise exception 'The owner role cannot be removed. Transfer ownership first.' using errcode = '42501';
    end if;
    if new.role = 'owner' and old.role <> 'owner' and not public.is_owner(new.company_id) then
      raise exception 'Only the owner can grant the owner role.' using errcode = '42501';
    end if;
    if old.user_id = (select auth.uid()) and new.role <> old.role and old.role <> 'owner' then
      raise exception 'You cannot change your own role.' using errcode = '42501';
    end if;
    -- Administrator access is granted, changed and revoked by the owner only.
    if new.role <> old.role and (new.role = 'admin' or old.role = 'admin') and not public.is_owner(new.company_id) then
      raise exception 'Only the owner can grant or change administrator access.' using errcode = '42501';
    end if;
    return new;
  end if;

  if old.role = 'admin' and old.user_id <> (select auth.uid()) and not public.is_owner(old.company_id)
     and exists (select 1 from public.companies where id = old.company_id) then
    raise exception 'Only the owner can remove an administrator.' using errcode = '42501';
  end if;

  -- DELETE: owners cannot be removed while the company and the user still exist
  -- (cascading deletes of the company or the auth user are allowed).
  if old.role = 'owner'
     and exists (select 1 from public.companies where id = old.company_id)
     and exists (select 1 from auth.users where id = old.user_id) then
    raise exception 'The company owner cannot be removed.' using errcode = '42501';
  end if;
  return old;
end;
$$;

create trigger company_memberships_guard
  before update or delete on public.company_memberships
  for each row execute function public.guard_membership_change();

-- ---------- departments & manager scopes -------------------------------------
create policy "departments: members read" on public.departments
  for select to authenticated using (public.is_member(company_id));
create policy "departments: admins insert" on public.departments
  for insert to authenticated with check (public.is_admin(company_id));
create policy "departments: admins update" on public.departments
  for update to authenticated using (public.is_admin(company_id)) with check (public.is_admin(company_id));
create policy "departments: admins delete" on public.departments
  for delete to authenticated using (public.is_admin(company_id));

create policy "manager_scopes: members read" on public.manager_scopes
  for select to authenticated using (public.is_member(company_id));
create policy "manager_scopes: admins insert" on public.manager_scopes
  for insert to authenticated with check (public.is_admin(company_id));
create policy "manager_scopes: admins delete" on public.manager_scopes
  for delete to authenticated using (public.is_admin(company_id));

-- ---------- employees --------------------------------------------------------
create policy "employees: members read" on public.employees
  for select to authenticated using (public.is_member(company_id));
create policy "employees: admins insert" on public.employees
  for insert to authenticated with check (public.is_admin(company_id));
create policy "employees: admins or scoped managers update" on public.employees
  for update to authenticated
  using (public.can_manage_department(company_id, department_id))
  with check (public.can_manage_department(company_id, department_id));
create policy "employees: admins delete" on public.employees
  for delete to authenticated using (public.is_admin(company_id));
-- Login links (user_id) are only set by accept_invitation()/create_company().
revoke update on public.employees from authenticated;
grant update (full_name, email, job_title, department_id, weekly_hours, status) on public.employees to authenticated;

-- ---------- employee_time_off ------------------------------------------------
create policy "time_off: managers or self read" on public.employee_time_off
  for select to authenticated
  using (public.is_manager(company_id) or employee_id in (select public.my_employee_ids()));
create policy "time_off: scoped managers write" on public.employee_time_off
  for all to authenticated
  using (
    public.can_manage_department(company_id,
      (select e.department_id from public.employees e where e.id = employee_id))
  )
  with check (
    public.can_manage_department(company_id,
      (select e.department_id from public.employees e where e.id = employee_id))
  );

-- ---------- skills -----------------------------------------------------------
create policy "skills: members read" on public.skills
  for select to authenticated using (public.is_member(company_id));
create policy "skills: managers write" on public.skills
  for all to authenticated using (public.is_manager(company_id)) with check (public.is_manager(company_id));

create policy "employee_skills: members read" on public.employee_skills
  for select to authenticated using (public.is_member(company_id));
create policy "employee_skills: scoped managers write" on public.employee_skills
  for all to authenticated
  using (
    public.can_manage_department(company_id,
      (select e.department_id from public.employees e where e.id = employee_id))
  )
  with check (
    public.can_manage_department(company_id,
      (select e.department_id from public.employees e where e.id = employee_id))
  );

-- ---------- projects ---------------------------------------------------------
create policy "projects: members read" on public.projects
  for select to authenticated using (public.is_member(company_id));
create policy "projects: managers insert" on public.projects
  for insert to authenticated with check (public.is_manager(company_id));
create policy "projects: managers update" on public.projects
  for update to authenticated using (public.is_manager(company_id)) with check (public.is_manager(company_id));
create policy "projects: admins delete" on public.projects
  for delete to authenticated using (public.is_admin(company_id));

-- ---------- tasks ------------------------------------------------------------
create policy "tasks: managers, creators and assignees read" on public.tasks
  for select to authenticated
  using (
    public.is_manager(company_id)
    or created_by = (select auth.uid())
    or id in (select public.my_task_ids())
  );
create policy "tasks: managers insert" on public.tasks
  for insert to authenticated
  with check (public.is_manager(company_id) and created_by = (select auth.uid()));
create policy "tasks: managers or assignees update" on public.tasks
  for update to authenticated
  using (public.is_manager(company_id) or id in (select public.my_task_ids()))
  with check (public.is_manager(company_id) or id in (select public.my_task_ids()));
create policy "tasks: managers delete" on public.tasks
  for delete to authenticated using (public.is_manager(company_id));

-- Employees (non-managers) may only change progress-related fields on their tasks.
create or replace function public.guard_task_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or public.is_manager(old.company_id) then
    return new;
  end if;
  if new.title is distinct from old.title
     or new.description is distinct from old.description
     or new.priority is distinct from old.priority
     or new.estimated_hours is distinct from old.estimated_hours
     or new.start_date is distinct from old.start_date
     or new.due_date is distinct from old.due_date
     or new.project_id is distinct from old.project_id
     or new.created_by is distinct from old.created_by then
    raise exception 'Employees can update status, progress, actual hours and waiting details only.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger tasks_guard_update
  before update on public.tasks
  for each row execute function public.guard_task_update();

-- Keep completion metadata consistent.
create or replace function public.task_completion_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'completed' and (tg_op = 'INSERT' or old.status is distinct from 'completed') then
    new.completed_at = now();
    new.progress = 100;
  elsif new.status <> 'completed' then
    new.completed_at = null;
    if new.progress = 100 then
      new.progress = 90;
    end if;
  end if;
  if new.status <> 'waiting' then
    new.waiting_on_employee_id = null;
    new.waiting_reason = null;
  end if;
  return new;
end;
$$;

create trigger tasks_completion_fields
  before insert or update on public.tasks
  for each row execute function public.task_completion_fields();

-- ---------- task_assignments -------------------------------------------------
create policy "assignments: visible with task" on public.task_assignments
  for select to authenticated
  using (
    public.is_manager(company_id)
    or employee_id in (select public.my_employee_ids())
    or public.can_view_task(task_id)
  );
create policy "assignments: managers insert" on public.task_assignments
  for insert to authenticated with check (public.is_manager(company_id));
create policy "assignments: managers delete" on public.task_assignments
  for delete to authenticated using (public.is_manager(company_id));

-- ---------- task_skills ------------------------------------------------------
create policy "task_skills: visible with task" on public.task_skills
  for select to authenticated using (public.can_view_task(task_id));
create policy "task_skills: managers write" on public.task_skills
  for all to authenticated using (public.is_manager(company_id)) with check (public.is_manager(company_id));

-- ---------- task_comments ----------------------------------------------------
create policy "comments: visible with task" on public.task_comments
  for select to authenticated using (public.can_view_task(task_id));
create policy "comments: insert on visible tasks as self" on public.task_comments
  for insert to authenticated
  with check (
    public.is_member(company_id)
    and public.can_view_task(task_id)
    and author_id = (select auth.uid())
  );
create policy "comments: authors or managers delete" on public.task_comments
  for delete to authenticated
  using (author_id = (select auth.uid()) or public.is_manager(company_id));

-- ---------- notifications ----------------------------------------------------
-- Created by triggers / the server. Users manage only their own.
create policy "notifications: read own" on public.notifications
  for select to authenticated using (user_id = (select auth.uid()));
create policy "notifications: update own" on public.notifications
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "notifications: delete own" on public.notifications
  for delete to authenticated using (user_id = (select auth.uid()));
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

-- ---------- activity_log -----------------------------------------------------
create policy "activity: managers read" on public.activity_log
  for select to authenticated using (public.is_manager(company_id));

-- ---------- workload_snapshots -----------------------------------------------
create policy "snapshots: managers or self read" on public.workload_snapshots
  for select to authenticated
  using (public.is_manager(company_id) or employee_id in (select public.my_employee_ids()));
create policy "snapshots: managers insert" on public.workload_snapshots
  for insert to authenticated with check (public.is_manager(company_id));
create policy "snapshots: managers update" on public.workload_snapshots
  for update to authenticated using (public.is_manager(company_id)) with check (public.is_manager(company_id));

-- ---------- invitations ------------------------------------------------------
create policy "invitations: admins read" on public.invitations
  for select to authenticated using (public.is_admin(company_id));
create policy "invitations: admins create (not in demo workspaces)" on public.invitations
  for insert to authenticated
  with check (
    public.is_admin(company_id)
    and invited_by = (select auth.uid())
    and (role <> 'admin' or public.is_owner(company_id))
    and not exists (select 1 from public.companies c where c.id = company_id and c.is_demo)
  );
create policy "invitations: admins delete" on public.invitations
  for delete to authenticated using (public.is_admin(company_id));

-- ---------- subscriptions ----------------------------------------------------
create policy "subscriptions: members read" on public.subscriptions
  for select to authenticated using (public.is_member(company_id));
revoke insert, update, delete on public.subscriptions from authenticated;

-- ---------------------------------------------------------------------------
-- 20261218000003_functions.sql
-- ---------------------------------------------------------------------------

-- =============================================================================
-- WorkloadIQ — business functions and triggers
-- =============================================================================

-- ---------- Seat limit (plan enforcement in the database) --------------------
create or replace function public.enforce_seat_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer;
  v_active integer;
begin
  if new.status <> 'active' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'active' then
    return new;
  end if;
  -- Non-members are rejected by RLS right after this trigger; don't reveal plan details.
  if (select auth.uid()) is not null and not public.is_member(new.company_id) then
    return new;
  end if;

  select seat_limit into v_limit from public.subscriptions where company_id = new.company_id;
  v_limit := coalesce(v_limit, 3);

  select count(*) into v_active
  from public.employees
  where company_id = new.company_id and status = 'active' and id <> new.id;

  if v_active >= v_limit then
    raise exception 'SEAT_LIMIT: Your plan allows % active employees. Upgrade your plan or deactivate an employee.', v_limit
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger employees_seat_limit
  before insert or update of status on public.employees
  for each row execute function public.enforce_seat_limit();

-- ---------- Notifications helper ---------------------------------------------
-- Inserts a notification if the recipient's preferences allow it. Not callable
-- by clients (execute revoked below); used from triggers and server jobs.
create or replace function public.notify_user(
  p_user_id uuid,
  p_company_id uuid,
  p_type text,
  p_title text,
  p_body text default null,
  p_link text default null,
  p_task_id uuid default null,
  p_dedupe_key text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_enabled boolean;
begin
  if p_user_id is null then
    return;
  end if;
  select coalesce((notification_prefs ->> p_type)::boolean, true) into v_enabled
  from public.profiles where id = p_user_id;
  if v_enabled is false then
    return;
  end if;

  insert into public.notifications (company_id, user_id, type, title, body, link, task_id, dedupe_key)
  values (p_company_id, p_user_id, p_type, left(p_title, 200), left(p_body, 1000), p_link, p_task_id, p_dedupe_key)
  on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing;
end;
$$;

revoke execute on function public.notify_user(uuid, uuid, text, text, text, text, uuid, text) from public, anon, authenticated;

create or replace function public.actor_display_name(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(btrim(full_name), ''), split_part(email, '@', 1), 'Someone')
  from public.profiles where id = p_user;
$$;

-- ---------- Activity log helper ----------------------------------------------
create or replace function public.log_activity(
  p_company_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_summary text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
begin
  insert into public.activity_log (company_id, actor_id, actor_name, action, entity_type, entity_id, summary)
  values (
    p_company_id,
    v_actor,
    coalesce(public.actor_display_name(v_actor), 'System'),
    p_action,
    p_entity_type,
    p_entity_id,
    left(p_summary, 500)
  );
end;
$$;

revoke execute on function public.log_activity(uuid, text, text, uuid, text) from public, anon, authenticated;

-- ---------- Task triggers: activity + completion notifications ---------------
create or replace function public.on_task_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_actor_name text := coalesce(public.actor_display_name((select auth.uid())), 'Someone');
begin
  if tg_op = 'INSERT' then
    perform public.log_activity(new.company_id, 'task.created', 'task', new.id,
      format('created task "%s"', new.title));
    return new;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'completed' then
      perform public.log_activity(new.company_id, 'task.completed', 'task', new.id,
        format('completed "%s"', new.title));
      if new.created_by is not null and new.created_by is distinct from v_actor then
        perform public.notify_user(new.created_by, new.company_id, 'task_completed',
          format('Task completed: %s', new.title),
          format('%s marked this task as completed.', v_actor_name),
          '/tasks/' || new.id, new.id, null);
      end if;
    else
      perform public.log_activity(new.company_id, 'task.status_changed', 'task', new.id,
        format('moved "%s" to %s', new.title, replace(new.status::text, '_', ' ')));
    end if;
  end if;
  return new;
end;
$$;

create trigger tasks_after_change
  after insert or update of status on public.tasks
  for each row execute function public.on_task_change();

-- ---------- Assignment trigger: notify the assignee --------------------------
create or replace function public.on_task_assigned()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_name text;
  v_title text;
  v_due date;
begin
  select e.user_id, e.full_name into v_user, v_name from public.employees e where e.id = new.employee_id;
  select t.title, t.due_date into v_title, v_due from public.tasks t where t.id = new.task_id;

  perform public.log_activity(new.company_id, 'task.assigned', 'task', new.task_id,
    format('assigned "%s" to %s', v_title, v_name));

  if v_user is not null and v_user is distinct from (select auth.uid()) then
    perform public.notify_user(v_user, new.company_id, 'task_assigned',
      format('New task: %s', v_title),
      case when v_due is not null then format('Due %s', to_char(v_due, 'Mon DD, YYYY')) else 'No deadline set' end,
      '/tasks/' || new.task_id, new.task_id, null);
  end if;
  return new;
end;
$$;

create trigger task_assignments_after_insert
  after insert on public.task_assignments
  for each row execute function public.on_task_assigned();

-- ---------- Comment trigger: notify assignees and the task creator -----------
create or replace function public.on_task_comment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
  v_creator uuid;
  v_author_name text := coalesce(public.actor_display_name(new.author_id), 'Someone');
  v_recipient uuid;
begin
  select title, created_by into v_title, v_creator from public.tasks where id = new.task_id;

  for v_recipient in
    select distinct u from (
      select e.user_id as u
      from public.task_assignments ta
      join public.employees e on e.id = ta.employee_id
      where ta.task_id = new.task_id and e.user_id is not null
      union
      select v_creator
    ) r
    where u is not null and u is distinct from new.author_id
  loop
    perform public.notify_user(v_recipient, new.company_id, 'comment',
      format('%s commented on "%s"', v_author_name, v_title),
      left(new.body, 200),
      '/tasks/' || new.task_id, new.task_id, null);
  end loop;
  return new;
end;
$$;

create trigger task_comments_after_insert
  after insert on public.task_comments
  for each row execute function public.on_task_comment();

-- ---------- Activity for employees and projects ------------------------------
create or replace function public.on_employee_or_project_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'employees' then
    perform public.log_activity(new.company_id, 'employee.added', 'employee', new.id,
      format('added %s to the team', new.full_name));
  else
    perform public.log_activity(new.company_id, 'project.created', 'project', new.id,
      format('created project "%s"', new.name));
  end if;
  return new;
end;
$$;

create trigger employees_after_insert
  after insert on public.employees
  for each row execute function public.on_employee_or_project_insert();
create trigger projects_after_insert
  after insert on public.projects
  for each row execute function public.on_employee_or_project_insert();

-- ---------- Invitation trigger: in-app notice if the invitee already has an account
create or replace function public.on_invitation_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_company text;
begin
  select id into v_user from public.profiles where lower(email) = lower(new.email) limit 1;
  select name into v_company from public.companies where id = new.company_id;
  if v_user is not null then
    perform public.notify_user(v_user, new.company_id, 'invitation',
      format('You were invited to join %s', v_company),
      'Open the invitation link sent to your email to accept.',
      null, null, 'invitation:' || new.id);
  end if;
  return new;
end;
$$;

create trigger invitations_after_insert
  after insert on public.invitations
  for each row execute function public.on_invitation_created();

-- ---------- RPC: create a company workspace (onboarding) ---------------------
create or replace function public.create_company(
  p_name text,
  p_company_size text default null,
  p_industry text default null,
  p_employee_count integer default null,
  p_timezone text default 'UTC',
  p_add_self_as_employee boolean default true,
  p_job_title text default null,
  p_weekly_hours numeric default 40,
  p_is_demo boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_company uuid;
  v_profile public.profiles%rowtype;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_timezone is null or not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'Invalid time zone' using errcode = '22023';
  end if;
  if (select count(*) from public.company_memberships where user_id = v_user and role = 'owner') >= 10 then
    raise exception 'You can own at most 10 workspaces.' using errcode = 'P0001';
  end if;
  if p_is_demo and exists (
    select 1 from public.companies c
    join public.company_memberships m on m.company_id = c.id
    where m.user_id = v_user and c.is_demo
  ) then
    raise exception 'You already have a demo workspace.' using errcode = 'P0001';
  end if;

  insert into public.companies (name, company_size, industry, employee_count, timezone, is_demo, created_by)
  values (btrim(p_name), p_company_size, nullif(btrim(p_industry), ''), p_employee_count, p_timezone, p_is_demo, v_user)
  returning id into v_company;

  insert into public.company_settings (company_id) values (v_company);
  insert into public.company_memberships (company_id, user_id, role) values (v_company, v_user, 'owner');

  -- Demo workspaces get a fixed sandbox allowance; real workspaces start on Free.
  insert into public.subscriptions (company_id, plan, status, seat_limit)
  values (
    v_company,
    case when p_is_demo then 'growth' else 'free' end,
    case when p_is_demo then 'demo' else 'active' end,
    case when p_is_demo then 25 else 3 end
  );

  if p_add_self_as_employee then
    select * into v_profile from public.profiles where id = v_user;
    insert into public.employees (company_id, user_id, full_name, email, job_title, weekly_hours)
    values (
      v_company,
      v_user,
      coalesce(nullif(btrim(v_profile.full_name), ''), split_part(v_profile.email, '@', 1), 'Owner'),
      v_profile.email,
      nullif(btrim(p_job_title), ''),
      coalesce(p_weekly_hours, 40)
    );
  end if;

  return v_company;
end;
$$;

revoke execute on function public.create_company(text, text, text, integer, text, boolean, text, numeric, boolean) from public, anon;
grant execute on function public.create_company(text, text, text, integer, text, boolean, text, numeric, boolean) to authenticated;

-- ---------- RPC: invitation preview (for the accept page) --------------------
create or replace function public.get_invitation_preview(p_token text)
returns table (company_name text, email text, role public.member_role, expired boolean, accepted boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select c.name, i.email, i.role, i.expires_at < now(), i.accepted_at is not null
  from public.invitations i
  join public.companies c on c.id = i.company_id
  where i.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

revoke execute on function public.get_invitation_preview(text) from public;
grant execute on function public.get_invitation_preview(text) to anon, authenticated;

-- ---------- RPC: accept an invitation ----------------------------------------
create or replace function public.accept_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_email text;
  v_inv public.invitations%rowtype;
  v_profile public.profiles%rowtype;
  v_employee uuid;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  select email into v_email from auth.users where id = v_user;

  select * into v_inv from public.invitations
  where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
  for update;

  if not found then
    raise exception 'This invitation link is not valid.' using errcode = 'P0001';
  end if;
  if v_inv.accepted_at is not null then
    raise exception 'This invitation has already been used.' using errcode = 'P0001';
  end if;
  if v_inv.expires_at < now() then
    raise exception 'This invitation has expired. Ask your administrator for a new one.' using errcode = 'P0001';
  end if;
  if lower(v_email) <> lower(v_inv.email) then
    raise exception 'This invitation was sent to a different email address.' using errcode = '42501';
  end if;

  insert into public.company_memberships (company_id, user_id, role)
  values (v_inv.company_id, v_user, v_inv.role)
  on conflict (company_id, user_id) do nothing;

  -- Link to an employee record: the one named on the invite, else one with the same
  -- email, else create one.
  if not exists (select 1 from public.employees where company_id = v_inv.company_id and user_id = v_user) then
    v_employee := v_inv.employee_id;
    if v_employee is null then
      select id into v_employee from public.employees
      where company_id = v_inv.company_id and lower(email) = lower(v_email) and user_id is null
      limit 1;
    end if;

    if v_employee is not null then
      update public.employees set user_id = v_user
      where id = v_employee and user_id is null;
    else
      select * into v_profile from public.profiles where id = v_user;
      insert into public.employees (company_id, user_id, full_name, email)
      values (
        v_inv.company_id,
        v_user,
        coalesce(nullif(btrim(v_profile.full_name), ''), split_part(v_email, '@', 1)),
        v_email
      );
    end if;
  end if;

  update public.invitations set accepted_at = now() where id = v_inv.id;

  perform public.log_activity(v_inv.company_id, 'member.joined', 'membership', v_user,
    format('joined the workspace as %s', v_inv.role));

  return v_inv.company_id;
end;
$$;

revoke execute on function public.accept_invitation(text) from public, anon;
grant execute on function public.accept_invitation(text) to authenticated;

-- ---------- Job: deadline and overdue notifications --------------------------
-- Run daily (Vercel cron → /api/cron/daily, or pg_cron). Idempotent via dedupe keys.
create or replace function public.generate_deadline_notifications()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_count integer := 0;
begin
  for r in
    select t.id as task_id, t.title, t.due_date, t.company_id, e.user_id,
           (now() at time zone c.timezone)::date as today,
           s.deadline_warning_days
    from public.tasks t
    join public.companies c on c.id = t.company_id
    join public.company_settings s on s.company_id = t.company_id
    join public.task_assignments ta on ta.task_id = t.id
    join public.employees e on e.id = ta.employee_id
    where t.status <> 'completed'
      and t.due_date is not null
      and e.user_id is not null
      and t.due_date <= (now() at time zone c.timezone)::date + s.deadline_warning_days
  loop
    if r.due_date < r.today then
      perform public.notify_user(r.user_id, r.company_id, 'overdue',
        format('Overdue: %s', r.title),
        format('This task was due %s.', to_char(r.due_date, 'Mon DD, YYYY')),
        '/tasks/' || r.task_id, r.task_id, 'overdue:' || r.task_id || ':' || r.due_date);
    else
      perform public.notify_user(r.user_id, r.company_id, 'deadline',
        format('Due soon: %s', r.title),
        format('This task is due %s.', to_char(r.due_date, 'Mon DD, YYYY')),
        '/tasks/' || r.task_id, r.task_id, 'deadline:' || r.task_id || ':' || r.due_date);
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke execute on function public.generate_deadline_notifications() from public, anon, authenticated;
grant execute on function public.generate_deadline_notifications() to service_role;

-- Lock down internal helpers that clients have no reason to call directly.
revoke execute on function public.actor_display_name(uuid) from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 20261218000004_plan_limits.sql
-- ---------------------------------------------------------------------------

-- =============================================================================
-- WorkloadIQ — plan limits enforced in the database (in addition to the app).
-- project_limit mirrors src/lib/plans.ts and is written by the Stripe webhook.
-- NULL = unlimited.
-- =============================================================================

alter table public.subscriptions add column if not exists project_limit integer default 2
  check (project_limit is null or project_limit >= 0);

-- Paid / demo workspaces created before this migration: unlimited.
update public.subscriptions set project_limit = null where plan <> 'free' or status = 'demo';

create or replace function public.enforce_project_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer;
  v_status text;
  v_count integer;
begin
  -- Archived projects never count; un-archiving does.
  if new.status = 'archived' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status <> 'archived' then
    return new;
  end if;
  if (select auth.uid()) is not null and not public.is_member(new.company_id) then
    return new; -- RLS rejects; don't reveal plan details
  end if;

  select project_limit, status into v_limit, v_status
  from public.subscriptions where company_id = new.company_id;
  if v_limit is null or v_status = 'demo' then
    return new;
  end if;

  select count(*) into v_count
  from public.projects
  where company_id = new.company_id and status <> 'archived' and id <> new.id;

  if v_count >= v_limit then
    raise exception 'PROJECT_LIMIT: Your plan allows % projects. Archive a project or upgrade your plan.', v_limit
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists projects_limit on public.projects;
create trigger projects_limit
  before insert or update of status on public.projects
  for each row execute function public.enforce_project_limit();

-- Demo workspaces are created as 'growth'/'demo'; make sure they get no project cap.
create or replace function public.subscriptions_project_limit_default()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and (new.plan <> 'free' or new.status = 'demo') and new.project_limit = 2 then
    new.project_limit := null;
  end if;
  return new;
end;
$$;

drop trigger if exists subscriptions_project_limit_default on public.subscriptions;
create trigger subscriptions_project_limit_default
  before insert on public.subscriptions
  for each row execute function public.subscriptions_project_limit_default();

-- ---------------------------------------------------------------------------
-- 20261219000005_employee_privacy.sql
-- ---------------------------------------------------------------------------

-- =============================================================================
-- Employee privacy: people with the "employee" role only get what they need.
--
-- Before: any member of a workspace could read every colleague's employee record
-- (email, weekly hours, status), every colleague's profile (email, notification
-- settings) and everyone's skills. The app never showed this to employees, but it
-- was readable through the database API.
--
-- After:
--   * employees table   - managers/admins/owner see everyone; others see only
--                          their own record.
--   * employee_skills    - managers see all; others only their own.
--   * profiles           - you see your own; managers see their team's (needed
--                          for the members page and email notifications).
--   * Colleague names and job titles (needed to show who else is on a task, who
--     you're waiting on, and who wrote a comment) come from two narrow functions
--     that return names only - never email, hours or settings.
--
-- Safe to run more than once.
-- =============================================================================

-- ---------- employees ---------------------------------------------------------
drop policy if exists "employees: members read" on public.employees;
drop policy if exists "employees: managers or self read" on public.employees;
create policy "employees: managers or self read" on public.employees
  for select to authenticated
  using (public.is_manager(company_id) or user_id = (select auth.uid()));

-- ---------- employee_skills ---------------------------------------------------
drop policy if exists "employee_skills: members read" on public.employee_skills;
drop policy if exists "employee_skills: managers or self read" on public.employee_skills;
create policy "employee_skills: managers or self read" on public.employee_skills
  for select to authenticated
  using (public.is_manager(company_id) or employee_id in (select public.my_employee_ids()));

-- ---------- profiles ----------------------------------------------------------
-- Does the caller manage (owner/admin/manager) a workspace the other user belongs to?
create or replace function public.manages_user(other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.company_memberships a
    join public.company_memberships b on a.company_id = b.company_id
    where a.user_id = (select auth.uid())
      and a.role in ('owner', 'admin', 'manager')
      and b.user_id = other
  );
$$;
revoke execute on function public.manages_user(uuid) from public, anon;
grant execute on function public.manages_user(uuid) to authenticated;

drop policy if exists "profiles: read own or colleagues" on public.profiles;
drop policy if exists "profiles: read own or managed" on public.profiles;
create policy "profiles: read own or managed" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.manages_user(id));

-- ---------- name-only lookups for every member --------------------------------
-- Colleagues' names and job titles in one workspace (no email, hours or status).
create or replace function public.colleague_directory(p_company uuid)
returns table (id uuid, full_name text, job_title text)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id, e.full_name, e.job_title
  from public.employees e
  where e.company_id = p_company
    and public.is_member(p_company)
  order by e.full_name;
$$;
revoke execute on function public.colleague_directory(uuid) from public, anon;
grant execute on function public.colleague_directory(uuid) to authenticated;

-- Display names of workspace members (for comment authors).
create or replace function public.member_names(p_company uuid)
returns table (user_id uuid, full_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, coalesce(nullif(p.full_name, ''), split_part(p.email, '@', 1))
  from public.company_memberships m
  join public.profiles p on p.id = m.user_id
  where m.company_id = p_company
    and public.is_member(p_company);
$$;
revoke execute on function public.member_names(uuid) from public, anon;
grant execute on function public.member_names(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 20261220000006_promo_codes.sql
-- ---------------------------------------------------------------------------

-- =============================================================================
-- WorkloadIQ — promo codes (e.g. IQ2027 = Business plan free for 3 months).
--
-- * A workspace owner enters a code on the Billing page. No card, no Stripe.
-- * redeem_promo_code() checks the code and the workspace, then puts the
--   workspace on the code's plan with status 'promo' until current_period_end.
-- * When that date passes, the workspace is treated as Free everywhere: in the
--   app, in the seat/project limit triggers below, and expire_promotions()
--   (run by the daily job) writes the Free plan back to the row.
-- * Codes are managed with SQL only (see the README). Clients can't read or
--   change them.
--
-- Safe to run more than once.
-- =============================================================================

create table if not exists public.promo_codes (
  code text primary key check (code = upper(code) and code ~ '^[A-Z0-9_-]{3,40}$'),
  plan text not null check (plan in ('starter', 'growth', 'business')),
  months integer not null check (months between 1 and 24),
  active boolean not null default true,
  -- Last moment the code can be redeemed (NULL = no end date).
  redeemable_until timestamptz,
  -- Total workspaces that may use the code (NULL = unlimited).
  max_redemptions integer check (max_redemptions is null or max_redemptions > 0),
  description text,
  created_at timestamptz not null default now()
);

create table if not exists public.promo_redemptions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  code text not null references public.promo_codes (code) on update cascade,
  plan text not null,
  redeemed_by uuid references auth.users (id) on delete set null,
  redeemed_at timestamptz not null default now(),
  ends_at timestamptz not null,
  unique (company_id, code)
);
create index if not exists promo_redemptions_code_idx on public.promo_redemptions (code);

alter table public.promo_codes enable row level security;
alter table public.promo_redemptions enable row level security;

-- promo_codes: no policies at all, so no client can list or guess codes by reading.
revoke all on public.promo_codes from anon, authenticated;

-- promo_redemptions: the workspace's owner and admins can see their own history.
drop policy if exists "promo_redemptions: admins read" on public.promo_redemptions;
create policy "promo_redemptions: admins read" on public.promo_redemptions
  for select to authenticated using (public.is_admin(company_id));
revoke insert, update, delete on public.promo_redemptions from anon, authenticated;

-- The launch code. Edit or add codes with SQL (see the README).
insert into public.promo_codes (code, plan, months, description)
values ('IQ2027', 'business', 3, 'Launch offer: Business plan free for 3 months')
on conflict (code) do nothing;

-- Seat limit per plan. Mirrors src/lib/plans.ts.
create or replace function public.plan_seat_limit(p_plan text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_plan when 'starter' then 15 when 'growth' then 50 when 'business' then 150 else 3 end;
$$;

-- ---------- Redeem ----------------------------------------------------------
create or replace function public.redeem_promo_code(p_company uuid, p_code text)
returns table (plan text, ends_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code public.promo_codes;
  v_sub public.subscriptions;
  v_is_demo boolean;
  v_used integer;
  v_ends timestamptz;
  v_norm text := upper(btrim(coalesce(p_code, '')));
begin
  if (select auth.uid()) is null or not public.is_owner(p_company) then
    raise exception 'PROMO_FORBIDDEN: Only the workspace owner can redeem a promo code.' using errcode = 'P0001';
  end if;

  select is_demo into v_is_demo from public.companies where id = p_company;
  if v_is_demo then
    raise exception 'PROMO_DEMO: Promo codes can''t be used in a demo workspace. Create your real workspace first.' using errcode = 'P0001';
  end if;

  -- Lock the code so max_redemptions can't be exceeded by simultaneous requests.
  select * into v_code from public.promo_codes where code = v_norm for update;
  if not found or not v_code.active or (v_code.redeemable_until is not null and v_code.redeemable_until < now()) then
    raise exception 'PROMO_INVALID: That promo code isn''t valid.' using errcode = 'P0001';
  end if;

  if exists (select 1 from public.promo_redemptions r where r.company_id = p_company and r.code = v_code.code) then
    raise exception 'PROMO_USED: This workspace has already used that promo code.' using errcode = 'P0001';
  end if;

  if v_code.max_redemptions is not null then
    select count(*) into v_used from public.promo_redemptions r where r.code = v_code.code;
    if v_used >= v_code.max_redemptions then
      raise exception 'PROMO_INVALID: That promo code is no longer available.' using errcode = 'P0001';
    end if;
  end if;

  select * into v_sub from public.subscriptions s where s.company_id = p_company for update;
  if found and v_sub.stripe_subscription_id is not null and v_sub.status in ('active', 'trialing', 'past_due') then
    raise exception 'PROMO_PAID: This workspace already has a paid subscription, so a promo code can''t be added.' using errcode = 'P0001';
  end if;
  if found and v_sub.status = 'promo' and v_sub.current_period_end > now() then
    raise exception 'PROMO_ACTIVE: This workspace already has a promo until %.', to_char(v_sub.current_period_end, 'FMMonth FMDD, YYYY')
      using errcode = 'P0001';
  end if;

  v_ends := now() + make_interval(months => v_code.months);

  insert into public.promo_redemptions (company_id, code, plan, redeemed_by, ends_at)
  values (p_company, v_code.code, v_code.plan, (select auth.uid()), v_ends);

  insert into public.subscriptions (company_id, plan, status, seat_limit, project_limit, current_period_end, cancel_at_period_end)
  values (p_company, v_code.plan, 'promo', public.plan_seat_limit(v_code.plan), null, v_ends, false)
  on conflict (company_id) do update set
    plan = excluded.plan,
    status = 'promo',
    seat_limit = excluded.seat_limit,
    project_limit = null,
    current_period_end = excluded.current_period_end,
    cancel_at_period_end = false;

  perform public.log_activity(
    p_company, 'billing.promo_redeemed', 'company', p_company,
    format('Promo code %s redeemed: %s plan free until %s', v_code.code, initcap(v_code.plan), to_char(v_ends, 'FMMonth FMDD, YYYY'))
  );

  return query select v_code.plan, v_ends;
end;
$$;

revoke execute on function public.redeem_promo_code(uuid, text) from public, anon;
grant execute on function public.redeem_promo_code(uuid, text) to authenticated;

-- ---------- Expire (daily job, service role only) ---------------------------
create or replace function public.expire_promotions()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.subscriptions
  set plan = 'free', status = 'active', seat_limit = 3, project_limit = 2, current_period_end = null
  where status = 'promo' and current_period_end <= now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.expire_promotions() from public, anon, authenticated;
grant execute on function public.expire_promotions() to service_role;

-- ---------- Limits: an ended promo counts as Free, even before the daily job --
create or replace function public.enforce_seat_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer;
  v_status text;
  v_end timestamptz;
  v_active integer;
begin
  if new.status <> 'active' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'active' then
    return new;
  end if;
  -- Non-members are rejected by RLS right after this trigger; don't reveal plan details.
  if (select auth.uid()) is not null and not public.is_member(new.company_id) then
    return new;
  end if;

  select seat_limit, status, current_period_end into v_limit, v_status, v_end
  from public.subscriptions where company_id = new.company_id;
  if v_status = 'promo' and (v_end is null or v_end <= now()) then
    v_limit := 3;
  end if;
  v_limit := coalesce(v_limit, 3);

  select count(*) into v_active
  from public.employees
  where company_id = new.company_id and status = 'active' and id <> new.id;

  if v_active >= v_limit then
    raise exception 'SEAT_LIMIT: Your plan allows % active employees. Upgrade your plan or deactivate an employee.', v_limit
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create or replace function public.enforce_project_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer;
  v_status text;
  v_end timestamptz;
  v_count integer;
begin
  -- Archived projects never count; un-archiving does.
  if new.status = 'archived' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status <> 'archived' then
    return new;
  end if;
  if (select auth.uid()) is not null and not public.is_member(new.company_id) then
    return new; -- RLS rejects; don't reveal plan details
  end if;

  select project_limit, status, current_period_end into v_limit, v_status, v_end
  from public.subscriptions where company_id = new.company_id;
  if v_status = 'promo' and (v_end is null or v_end <= now()) then
    v_limit := 2;
  end if;
  if v_limit is null or v_status = 'demo' then
    return new;
  end if;

  select count(*) into v_count
  from public.projects
  where company_id = new.company_id and status <> 'archived' and id <> new.id;

  if v_count >= v_limit then
    raise exception 'PROJECT_LIMIT: Your plan allows % projects. Archive a project or upgrade your plan.', v_limit
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 20261221000007_multiple_titles_departments.sql
-- ---------------------------------------------------------------------------

-- =============================================================================
-- WorkloadIQ — people can have several job titles and be in several departments.
--
-- Titles: employees.job_titles (text[]) is the list. employees.job_title is
-- kept in step automatically ("Co-founder, CFO") so everything that shows a
-- single line of text keeps working.
--
-- Departments: employees.department_id stays as the person's MAIN department.
-- employee_departments lists EVERY department they belong to (main included).
-- A department-scoped manager can manage someone if any of that person's
-- departments is in the manager's scope.
--
-- Safe to run more than once.
-- =============================================================================

-- ---------- Job titles --------------------------------------------------------
create or replace function public.valid_job_titles(p text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(cardinality(p), 0) <= 5
    and not exists (select 1 from unnest(p) t where t is null or char_length(btrim(t)) not between 1 and 80);
$$;

alter table public.employees add column if not exists job_titles text[] not null default '{}';
alter table public.employees drop constraint if exists employees_job_titles_check;
alter table public.employees add constraint employees_job_titles_check check (public.valid_job_titles(job_titles));
-- The combined line can now be longer than one title.
alter table public.employees drop constraint if exists employees_job_title_check;
alter table public.employees add constraint employees_job_title_check check (char_length(job_title) <= 500);

create or replace function public.sync_job_titles()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if cardinality(new.job_titles) > 0 then
      new.job_title := array_to_string(new.job_titles, ', ');
    elsif new.job_title is not null and btrim(new.job_title) <> '' then
      new.job_titles := array[btrim(new.job_title)];
    else
      new.job_title := null;
    end if;
  elsif new.job_titles is distinct from old.job_titles then
    new.job_title := nullif(array_to_string(new.job_titles, ', '), '');
  elsif new.job_title is distinct from old.job_title then
    new.job_titles := case when new.job_title is null or btrim(new.job_title) = '' then '{}'::text[] else array[btrim(new.job_title)] end;
    new.job_title := nullif(btrim(new.job_title), '');
  end if;
  return new;
end;
$$;

drop trigger if exists employees_sync_job_titles on public.employees;
create trigger employees_sync_job_titles
  before insert or update of job_title, job_titles on public.employees
  for each row execute function public.sync_job_titles();

update public.employees
set job_titles = array[btrim(job_title)]
where cardinality(job_titles) = 0 and job_title is not null and btrim(job_title) <> '';

grant update (job_titles) on public.employees to authenticated;

-- ---------- Departments -------------------------------------------------------
create table if not exists public.employee_departments (
  company_id uuid not null references public.companies (id) on delete cascade,
  employee_id uuid not null,
  department_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (employee_id, department_id),
  foreign key (employee_id, company_id) references public.employees (id, company_id) on delete cascade,
  foreign key (department_id, company_id) references public.departments (id, company_id) on delete cascade
);
create index if not exists employee_departments_company_idx on public.employee_departments (company_id);
create index if not exists employee_departments_department_idx on public.employee_departments (department_id);

-- Everyone's current department becomes their first membership.
insert into public.employee_departments (company_id, employee_id, department_id)
select company_id, id, department_id from public.employees where department_id is not null
on conflict do nothing;

-- The main department is always one of the person's departments.
create or replace function public.ensure_main_department()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.department_id is not null then
    insert into public.employee_departments (company_id, employee_id, department_id)
    values (new.company_id, new.id, new.department_id)
    on conflict do nothing;
  end if;
  return null;
end;
$$;

drop trigger if exists employees_main_department on public.employees;
create trigger employees_main_department
  after insert or update of department_id on public.employees
  for each row execute function public.ensure_main_department();

-- If someone is removed from their main department, another of theirs becomes main.
create or replace function public.reassign_main_department()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.employees e
  set department_id = (
    select d.department_id from public.employee_departments d
    where d.employee_id = old.employee_id
    order by d.created_at, d.department_id
    limit 1
  )
  where e.id = old.employee_id and e.department_id = old.department_id;
  return null;
end;
$$;

drop trigger if exists employee_departments_reassign_main on public.employee_departments;
create trigger employee_departments_reassign_main
  after delete on public.employee_departments
  for each row execute function public.reassign_main_department();

-- Can the caller manage this person? Admins: always. Managers: if they are
-- company-wide, or any of the person's departments is in their scope.
create or replace function public.can_manage_employee(cid uuid, emp uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin(cid)
    or (
      public.member_role(cid) = 'manager'
      and (
        not exists (
          select 1 from public.manager_scopes s
          where s.company_id = cid and s.user_id = (select auth.uid())
        )
        or exists (
          select 1 from public.manager_scopes s
          where s.company_id = cid and s.user_id = (select auth.uid())
            and (
              s.department_id = (select e.department_id from public.employees e where e.id = emp and e.company_id = cid)
              or s.department_id in (select d.department_id from public.employee_departments d where d.employee_id = emp and d.company_id = cid)
            )
        )
      )
    );
$$;

revoke execute on function public.can_manage_employee(uuid, uuid) from public, anon;
grant execute on function public.can_manage_employee(uuid, uuid) to authenticated;

alter table public.employee_departments enable row level security;

drop policy if exists "employee_departments: managers or self read" on public.employee_departments;
create policy "employee_departments: managers or self read" on public.employee_departments
  for select to authenticated
  using (public.is_manager(company_id) or employee_id in (select public.my_employee_ids()));

drop policy if exists "employee_departments: scoped managers insert" on public.employee_departments;
create policy "employee_departments: scoped managers insert" on public.employee_departments
  for insert to authenticated
  with check (public.can_manage_employee(company_id, employee_id) and public.can_manage_department(company_id, department_id));

drop policy if exists "employee_departments: scoped managers delete" on public.employee_departments;
create policy "employee_departments: scoped managers delete" on public.employee_departments
  for delete to authenticated
  using (public.can_manage_employee(company_id, employee_id) and public.can_manage_department(company_id, department_id));

revoke update on public.employee_departments from anon, authenticated;

-- Existing rules now look at all of a person's departments, not just the main one.
drop policy if exists "employees: admins or scoped managers update" on public.employees;
create policy "employees: admins or scoped managers update" on public.employees
  for update to authenticated
  using (public.can_manage_employee(company_id, id))
  -- The main department must be one the manager manages, or one the person is already in.
  with check (
    public.can_manage_employee(company_id, id)
    and (
      public.can_manage_department(company_id, department_id)
      or department_id in (select d.department_id from public.employee_departments d where d.employee_id = id)
    )
  );

drop policy if exists "time_off: scoped managers write" on public.employee_time_off;
create policy "time_off: scoped managers write" on public.employee_time_off
  for all to authenticated
  using (public.can_manage_employee(company_id, employee_id))
  with check (public.can_manage_employee(company_id, employee_id));

drop policy if exists "employee_skills: scoped managers write" on public.employee_skills;
create policy "employee_skills: scoped managers write" on public.employee_skills
  for all to authenticated
  using (public.can_manage_employee(company_id, employee_id))
  with check (public.can_manage_employee(company_id, employee_id));

-- ---------------------------------------------------------------------------
-- 20261222000008_co_owners.sql
-- ---------------------------------------------------------------------------

-- =============================================================================
-- Co-owners: invite people as owners, with the same access as the workspace's
-- founder, without using a paid seat.
--
--   * Invitations can now carry the owner role (only owners can send them).
--   * Owners never use a seat: an employee record linked to an owner's login
--     doesn't count toward the plan's active-employee limit. seats_used() is the
--     one place that counts seats; the app and the limit trigger both use it.
--   * Up to 5 owners per workspace (so "everyone is an owner" can't sidestep
--     the plan's seat limit).
--   * Owners can change or remove other co-owners. The founder (the person who
--     created the workspace) can't be demoted or removed by anyone, and only the
--     founder can delete the workspace. If the founder's account is gone, any
--     owner can. There is always at least one owner.
--   * Accepting an invitation for a higher role upgrades an existing member.
--
-- Safe to run more than once.
-- =============================================================================

-- ---------- Seats -------------------------------------------------------------
-- The plan's seat limit right now (an ended promo counts as Free).
create or replace function public.seat_limit_for(p_company uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select case when s.status = 'promo' and (s.current_period_end is null or s.current_period_end <= now()) then 3 else s.seat_limit end
     from public.subscriptions s where s.company_id = p_company),
    3);
$$;
revoke execute on function public.seat_limit_for(uuid) from public, anon, authenticated;

-- Active employees that use a seat: everyone except people whose login is an owner.
create or replace function public.seats_used(p_company uuid, p_except uuid default null)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.employees e
  where e.company_id = p_company
    and e.status = 'active'
    and (p_except is null or e.id <> p_except)
    and not exists (
      select 1 from public.company_memberships m
      where m.company_id = e.company_id and m.user_id = e.user_id and m.role = 'owner'
    )
    and (public.is_member(p_company) or (select auth.uid()) is null);
$$;
revoke execute on function public.seats_used(uuid, uuid) from public, anon;
grant execute on function public.seats_used(uuid, uuid) to authenticated, service_role;

create or replace function public.enforce_seat_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer;
begin
  if new.status <> 'active' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'active' then
    return new;
  end if;
  -- Non-members are rejected by RLS right after this trigger; don't reveal plan details.
  if (select auth.uid()) is not null and not public.is_member(new.company_id) then
    return new;
  end if;
  -- Owners don't use a seat.
  if new.user_id is not null and exists (
    select 1 from public.company_memberships m
    where m.company_id = new.company_id and m.user_id = new.user_id and m.role = 'owner'
  ) then
    return new;
  end if;

  v_limit := public.seat_limit_for(new.company_id);
  if public.seats_used(new.company_id, new.id) >= v_limit then
    raise exception 'SEAT_LIMIT: Your plan allows % active employees. Upgrade your plan or deactivate an employee.', v_limit
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- ---------- Invitations can be for co-owners ----------------------------------
alter table public.invitations drop constraint if exists invitations_role_check;

drop policy if exists "invitations: admins create (not in demo workspaces)" on public.invitations;
create policy "invitations: admins create (not in demo workspaces)" on public.invitations
  for insert to authenticated
  with check (
    public.is_admin(company_id)
    and invited_by = (select auth.uid())
    and (role not in ('admin', 'owner') or public.is_owner(company_id))
    and not exists (select 1 from public.companies c where c.id = company_id and c.is_demo)
  );

-- ---------- Membership rules for several owners --------------------------------
create or replace function public.guard_membership_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_founder uuid;
  v_owners integer;
  v_emp uuid;
begin
  if v_caller is null then
    return coalesce(new, old); -- service role / system maintenance
  end if;

  select created_by into v_founder from public.companies where id = coalesce(new.company_id, old.company_id);

  if tg_op = 'UPDATE' then
    if new.role = old.role then
      return new;
    end if;
    -- accept_invitation() upgrades the accepting person's own membership.
    if current_setting('wiq.accepting_invite', true) = 'on' and old.user_id = v_caller then
      if new.role = 'owner' and (select count(*) from public.company_memberships
          where company_id = new.company_id and role = 'owner') >= 5 then
        raise exception 'This workspace already has the maximum of 5 owners.' using errcode = 'P0001';
      end if;
      return new;
    end if;

    if old.role = 'owner' then
      if old.user_id = v_founder then
        raise exception 'The founder''s owner role can''t be changed.' using errcode = '42501';
      end if;
      if not public.is_owner(old.company_id) then
        raise exception 'Only an owner can change a co-owner''s role.' using errcode = '42501';
      end if;
      -- Losing owner status means their employee record uses a seat again.
      select id into v_emp from public.employees
      where company_id = old.company_id and user_id = old.user_id and status = 'active';
      if v_emp is not null and public.seats_used(old.company_id) >= public.seat_limit_for(old.company_id) then
        raise exception 'SEAT_LIMIT: No free seat for this person as a non-owner. Upgrade your plan or deactivate an employee first.'
          using errcode = 'P0001';
      end if;
      return new;
    end if;

    if new.role = 'owner' then
      if not public.is_owner(new.company_id) then
        raise exception 'Only an owner can make someone a co-owner.' using errcode = '42501';
      end if;
      if (select count(*) from public.company_memberships where company_id = new.company_id and role = 'owner') >= 5 then
        raise exception 'This workspace already has the maximum of 5 owners.' using errcode = 'P0001';
      end if;
      return new;
    end if;

    if old.user_id = v_caller then
      raise exception 'You cannot change your own role.' using errcode = '42501';
    end if;
    -- Administrator access is granted, changed and revoked by owners only.
    if (new.role = 'admin' or old.role = 'admin') and not public.is_owner(new.company_id) then
      raise exception 'Only an owner can grant or change administrator access.' using errcode = '42501';
    end if;
    return new;
  end if;

  -- DELETE. Cascades from deleting the company or the user are always allowed.
  if not exists (select 1 from public.companies where id = old.company_id)
     or not exists (select 1 from auth.users where id = old.user_id) then
    return old;
  end if;

  if old.role = 'owner' then
    if old.user_id = v_founder then
      raise exception 'The workspace founder can''t be removed.' using errcode = '42501';
    end if;
    if old.user_id <> v_caller and not public.is_owner(old.company_id) then
      raise exception 'Only an owner can remove a co-owner.' using errcode = '42501';
    end if;
    select count(*) into v_owners from public.company_memberships where company_id = old.company_id and role = 'owner';
    if v_owners <= 1 then
      raise exception 'A workspace needs at least one owner.' using errcode = '42501';
    end if;
    return old;
  end if;

  if old.role = 'admin' and old.user_id <> v_caller and not public.is_owner(old.company_id) then
    raise exception 'Only an owner can remove an administrator.' using errcode = '42501';
  end if;
  return old;
end;
$$;

-- Only the founder deletes the workspace (any owner if the founder's account is gone).
drop policy if exists "companies: owner deletes" on public.companies;
create policy "companies: owner deletes" on public.companies
  for delete to authenticated
  using (
    public.is_owner(id)
    and (created_by = (select auth.uid()) or created_by is null
         or not exists (select 1 from public.company_memberships m
                        where m.company_id = companies.id and m.user_id = companies.created_by))
  );

-- ---------- Accepting an invitation ------------------------------------------
create or replace function public.accept_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_email text;
  v_inv public.invitations%rowtype;
  v_profile public.profiles%rowtype;
  v_employee uuid;
  v_current public.member_role;
  v_rank_new integer;
  v_rank_old integer;
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  select email into v_email from auth.users where id = v_user;

  select * into v_inv from public.invitations
  where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
  for update;

  if not found then
    raise exception 'This invitation link is not valid.' using errcode = 'P0001';
  end if;
  if v_inv.accepted_at is not null then
    raise exception 'This invitation has already been used.' using errcode = 'P0001';
  end if;
  if v_inv.expires_at < now() then
    raise exception 'This invitation has expired. Ask your administrator for a new one.' using errcode = 'P0001';
  end if;
  if lower(v_email) <> lower(v_inv.email) then
    raise exception 'This invitation was sent to a different email address.' using errcode = '42501';
  end if;
  if v_inv.role = 'owner' and (select count(*) from public.company_memberships
      where company_id = v_inv.company_id and role = 'owner' and user_id <> v_user) >= 5 then
    raise exception 'This workspace already has the maximum of 5 owners.' using errcode = 'P0001';
  end if;

  select role into v_current from public.company_memberships
  where company_id = v_inv.company_id and user_id = v_user;
  if v_current is null then
    insert into public.company_memberships (company_id, user_id, role)
    values (v_inv.company_id, v_user, v_inv.role);
  else
    -- Already a member: an invitation can raise their role, never lower it.
    v_rank_new := array_position(array['employee', 'manager', 'admin', 'owner'], v_inv.role::text);
    v_rank_old := array_position(array['employee', 'manager', 'admin', 'owner'], v_current::text);
    if v_rank_new > v_rank_old then
      perform set_config('wiq.accepting_invite', 'on', true);
      update public.company_memberships set role = v_inv.role
      where company_id = v_inv.company_id and user_id = v_user;
      perform set_config('wiq.accepting_invite', 'off', true);
    end if;
  end if;

  -- Link to an employee record: the one named on the invite, else one with the same
  -- email, else create one.
  if not exists (select 1 from public.employees where company_id = v_inv.company_id and user_id = v_user) then
    v_employee := v_inv.employee_id;
    if v_employee is null then
      select id into v_employee from public.employees
      where company_id = v_inv.company_id and lower(email) = lower(v_email) and user_id is null
      limit 1;
    end if;

    if v_employee is not null then
      update public.employees set user_id = v_user
      where id = v_employee and user_id is null;
    else
      select * into v_profile from public.profiles where id = v_user;
      insert into public.employees (company_id, user_id, full_name, email)
      values (
        v_inv.company_id,
        v_user,
        coalesce(nullif(btrim(v_profile.full_name), ''), split_part(v_email, '@', 1)),
        v_email
      );
    end if;
  end if;

  update public.invitations set accepted_at = now() where id = v_inv.id;

  perform public.log_activity(v_inv.company_id, 'member.joined', 'membership', v_user,
    format('joined the workspace as %s', case when v_inv.role = 'owner' then 'co-owner' else v_inv.role::text end));

  return v_inv.company_id;
end;
$$;

revoke execute on function public.accept_invitation(text) from public, anon;
grant execute on function public.accept_invitation(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 20261223000009_co_owners_use_seats.sql
-- ---------------------------------------------------------------------------

-- =============================================================================
-- Co-owners use a seat after all.
--
-- 20261222000008_co_owners.sql made owners free (their employee record didn't
-- count toward the plan's active-employee limit). This changes it back: every
-- active employee uses a seat, owners and co-owners included. Everything else
-- about co-owners stays the same (invites, founder protection, up to 5 owners).
--
-- Run after 20261222000008_co_owners.sql. Safe to run more than once.
-- =============================================================================

-- Every active employee uses a seat.
create or replace function public.seats_used(p_company uuid, p_except uuid default null)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.employees e
  where e.company_id = p_company
    and e.status = 'active'
    and (p_except is null or e.id <> p_except)
    and (public.is_member(p_company) or (select auth.uid()) is null);
$$;
revoke execute on function public.seats_used(uuid, uuid) from public, anon;
grant execute on function public.seats_used(uuid, uuid) to authenticated, service_role;

create or replace function public.enforce_seat_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer;
begin
  if new.status <> 'active' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'active' then
    return new;
  end if;
  -- Non-members are rejected by RLS right after this trigger; don't reveal plan details.
  if (select auth.uid()) is not null and not public.is_member(new.company_id) then
    return new;
  end if;

  v_limit := public.seat_limit_for(new.company_id);
  if public.seats_used(new.company_id, new.id) >= v_limit then
    raise exception 'SEAT_LIMIT: Your plan allows % active employees. Upgrade your plan or deactivate an employee.', v_limit
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- Same membership rules as before, minus the seat check when a co-owner is
-- demoted (a seat no longer changes hands).
create or replace function public.guard_membership_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
  v_founder uuid;
  v_owners integer;
begin
  if v_caller is null then
    return coalesce(new, old); -- service role / system maintenance
  end if;

  select created_by into v_founder from public.companies where id = coalesce(new.company_id, old.company_id);

  if tg_op = 'UPDATE' then
    if new.role = old.role then
      return new;
    end if;
    -- accept_invitation() upgrades the accepting person's own membership.
    if current_setting('wiq.accepting_invite', true) = 'on' and old.user_id = v_caller then
      if new.role = 'owner' and (select count(*) from public.company_memberships
          where company_id = new.company_id and role = 'owner') >= 5 then
        raise exception 'This workspace already has the maximum of 5 owners.' using errcode = 'P0001';
      end if;
      return new;
    end if;

    if old.role = 'owner' then
      if old.user_id = v_founder then
        raise exception 'The founder''s owner role can''t be changed.' using errcode = '42501';
      end if;
      if not public.is_owner(old.company_id) then
        raise exception 'Only an owner can change a co-owner''s role.' using errcode = '42501';
      end if;
      return new;
    end if;

    if new.role = 'owner' then
      if not public.is_owner(new.company_id) then
        raise exception 'Only an owner can make someone a co-owner.' using errcode = '42501';
      end if;
      if (select count(*) from public.company_memberships where company_id = new.company_id and role = 'owner') >= 5 then
        raise exception 'This workspace already has the maximum of 5 owners.' using errcode = 'P0001';
      end if;
      return new;
    end if;

    if old.user_id = v_caller then
      raise exception 'You cannot change your own role.' using errcode = '42501';
    end if;
    -- Administrator access is granted, changed and revoked by owners only.
    if (new.role = 'admin' or old.role = 'admin') and not public.is_owner(new.company_id) then
      raise exception 'Only an owner can grant or change administrator access.' using errcode = '42501';
    end if;
    return new;
  end if;

  -- DELETE. Cascades from deleting the company or the user are always allowed.
  if not exists (select 1 from public.companies where id = old.company_id)
     or not exists (select 1 from auth.users where id = old.user_id) then
    return old;
  end if;

  if old.role = 'owner' then
    if old.user_id = v_founder then
      raise exception 'The workspace founder can''t be removed.' using errcode = '42501';
    end if;
    if old.user_id <> v_caller and not public.is_owner(old.company_id) then
      raise exception 'Only an owner can remove a co-owner.' using errcode = '42501';
    end if;
    select count(*) into v_owners from public.company_memberships where company_id = old.company_id and role = 'owner';
    if v_owners <= 1 then
      raise exception 'A workspace needs at least one owner.' using errcode = '42501';
    end if;
    return old;
  end if;

  if old.role = 'admin' and old.user_id <> v_caller and not public.is_owner(old.company_id) then
    raise exception 'Only an owner can remove an administrator.' using errcode = '42501';
  end if;
  return old;
end;
$$;
