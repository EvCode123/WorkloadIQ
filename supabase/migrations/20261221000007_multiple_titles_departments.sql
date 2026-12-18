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
