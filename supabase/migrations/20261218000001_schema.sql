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
