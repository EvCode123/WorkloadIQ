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
