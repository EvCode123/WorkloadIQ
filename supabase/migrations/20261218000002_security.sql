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
