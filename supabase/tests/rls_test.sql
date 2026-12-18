-- =============================================================================
-- WorkloadIQ security tests. Run against a local database:
--   psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -v ON_ERROR_STOP=1 -f supabase/tests/rls_test.sql
-- Everything runs in a transaction that is rolled back. Any failed assertion aborts.
-- =============================================================================
begin;

-- Test users -------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-00000000000a', 'alice@acme.test', '{"full_name":"Alice Owner"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000b', 'bob@globex.test', '{"full_name":"Bob Other"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000c', 'carol@acme.test', '{"full_name":"Carol Employee"}', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000000d', 'dan@acme.test', '{"full_name":"Dan Admin"}', 'authenticated', 'authenticated');

create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to authenticated;

create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
end $$;

create or replace function pg_temp.as_admin() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create or replace function pg_temp.check(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'ASSERTION FAILED: %', msg; end if;
  raise notice 'ok - %', msg;
end $$;

-- Profiles are created by the auth trigger
select pg_temp.check((select count(*) from public.profiles where email like '%.test') = 4, 'profiles auto-created');

-- Alice creates Acme --------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into ids values ('acme', public.create_company('Acme', '11-50', 'Retail', 20, 'America/New_York', true, 'CEO', 40, false));
select pg_temp.check(public.member_role((select v from ids where k='acme')) = 'owner', 'alice is owner of acme');
select pg_temp.check((select count(*) from public.employees) = 1, 'owner added as employee');
select pg_temp.check((select plan from public.subscriptions) = 'free', 'starts on free plan');

insert into public.departments (company_id, name) select v, 'Marketing' from ids where k = 'acme';
insert into ids select 'dept', id from public.departments where name = 'Marketing';
insert into public.employees (company_id, full_name, email, department_id, weekly_hours)
  select (select v from ids where k='acme'), 'Carol Employee', 'carol@acme.test', (select v from ids where k='dept'), 30;
insert into ids select 'carol_emp', id from public.employees where email = 'carol@acme.test';

insert into public.projects (company_id, name) select v, 'Launch' from ids where k='acme';
insert into ids select 'proj', id from public.projects where name = 'Launch';
insert into public.tasks (company_id, project_id, title, estimated_hours, due_date, created_by)
  select (select v from ids where k='acme'), (select v from ids where k='proj'), 'Write copy', 8, current_date - 3, auth.uid();
insert into public.tasks (company_id, title, estimated_hours, created_by)
  select (select v from ids where k='acme'), 'Private manager task', 4, auth.uid();
insert into ids select 'task1', id from public.tasks where title = 'Write copy';
insert into ids select 'task2', id from public.tasks where title = 'Private manager task';

-- Seat limit (free = 3 seats; the owner's own record is free, Carol uses 1) ------
insert into public.employees (company_id, full_name) select v, 'Third Person' from ids where k='acme';
insert into public.employees (company_id, full_name) select v, 'Fourth Person' from ids where k='acme';
select pg_temp.check(public.seats_used((select v from ids where k='acme')) = 3, 'owner does not use a seat (3 of 3 used by others)');
do $$ begin
  insert into public.employees (company_id, full_name) select v, 'Fifth Person' from ids where k='acme';
  raise exception 'ASSERTION FAILED: seat limit not enforced';
exception when others then
  if sqlerrm like 'ASSERTION%' then raise; end if;
  raise notice 'ok - seat limit enforced (%)', left(sqlerrm, 40);
end $$;

-- Project limit (free = 2 non-archived projects; we have 1) ---------------------
insert into public.projects (company_id, name) select v, 'Second' from ids where k='acme';
do $$ begin
  insert into public.projects (company_id, name) select v, 'Third' from ids where k='acme';
  raise exception 'ASSERTION FAILED: project limit not enforced';
exception when others then
  if sqlerrm not like 'PROJECT_LIMIT%' then raise; end if;
  raise notice 'ok - project limit enforced';
end $$;
update public.projects set status = 'archived' where name = 'Second';
insert into public.projects (company_id, name) select v, 'Third' from ids where k='acme';
select pg_temp.check((select count(*) from public.projects where name = 'Third') = 1, 'archiving frees a project slot');
do $$ begin
  update public.projects set status = 'active' where name = 'Second';
  raise exception 'ASSERTION FAILED: unarchive bypassed project limit';
exception when others then
  if sqlerrm not like 'PROJECT_LIMIT%' then raise; end if;
  raise notice 'ok - un-archiving respects project limit';
end $$;

-- Invite Carol and Dan -----------------------------------------------------------
insert into public.invitations (company_id, email, role, employee_id, token_hash, invited_by)
  select (select v from ids where k='acme'), 'carol@acme.test', 'employee', (select v from ids where k='carol_emp'),
         encode(sha256(convert_to('carol-token', 'UTF8')), 'hex'), auth.uid();
-- Admin invite reuses the "Third Person" seat (so we stay within the limit): link by employee_id
insert into public.invitations (company_id, email, role, employee_id, token_hash, invited_by)
  select (select v from ids where k='acme'), 'dan@acme.test', 'admin', (select id from public.employees where full_name='Third Person'),
         encode(sha256(convert_to('dan-token', 'UTF8')), 'hex'), auth.uid();

-- Bob creates Globex --------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into ids values ('globex', public.create_company('Globex', '1-10', null, 5, 'UTC', true, null, 40, false));

-- Tenant isolation -----------------------------------------------------------------
select pg_temp.check((select count(*) from public.companies) = 1, 'bob sees only his company');
select pg_temp.check((select count(*) from public.employees where company_id = (select v from ids where k='acme')) = 0, 'bob cannot see acme employees');
select pg_temp.check((select count(*) from public.tasks) = 0, 'bob cannot see acme tasks');
select pg_temp.check((select count(*) from public.projects) = 0, 'bob cannot see acme projects');
select pg_temp.check((select count(*) from public.activity_log where company_id = (select v from ids where k='acme')) = 0, 'bob cannot see acme activity');
select pg_temp.check((select count(*) from public.invitations) = 0, 'bob cannot see acme invitations');
select pg_temp.check((select count(*) from public.profiles where email = 'alice@acme.test') = 0, 'bob cannot see alice profile');

do $$ begin
  insert into public.employees (company_id, full_name) select v, 'Spy' from ids where k='acme';
  raise exception 'ASSERTION FAILED: cross-tenant insert allowed';
exception when insufficient_privilege then raise notice 'ok - cross-tenant employee insert blocked';
end $$;

with u as (update public.tasks set title = 'hacked' where id = (select v from ids where k='task1') returning 1)
select pg_temp.check((select count(*) from u) = 0, 'cross-tenant task update affects 0 rows');

-- Bob cannot move his task into Acme's project (composite FK + RLS)
insert into public.tasks (company_id, title, created_by) select v, 'Globex task', auth.uid() from ids where k='globex';
do $$ begin
  update public.tasks set project_id = (select v from ids where k='proj') where title = 'Globex task';
  raise exception 'ASSERTION FAILED: cross-tenant project reference allowed';
exception when foreign_key_violation then raise notice 'ok - cross-tenant project reference blocked';
end $$;

-- Bob cannot change his company to a paid plan
do $$ begin
  update public.subscriptions set plan = 'business', seat_limit = 999;
  raise exception 'ASSERTION FAILED: subscription writable';
exception when insufficient_privilege then raise notice 'ok - subscription update denied';
end $$;
select pg_temp.check((select plan from public.subscriptions where company_id = (select v from ids where k='globex')) = 'free', 'subscription not client-writable');

-- Carol accepts her invitation ----------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
do $$ begin
  perform public.accept_invitation('dan-token');
  raise exception 'ASSERTION FAILED: accepted invitation for another email';
exception when insufficient_privilege then raise notice 'ok - invitation email mismatch rejected';
end $$;
select pg_temp.check(public.accept_invitation('carol-token') = (select v from ids where k='acme'), 'carol accepted invitation');
select pg_temp.check((select user_id from public.employees where id = (select v from ids where k='carol_emp')) = auth.uid(), 'carol linked to her employee record');

-- Before assignment Carol sees no tasks
select pg_temp.check((select count(*) from public.tasks) = 0, 'employee sees no unassigned tasks');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.task_assignments (company_id, task_id, employee_id, assigned_by)
  select (select v from ids where k='acme'), (select v from ids where k='task1'), (select v from ids where k='carol_emp'), auth.uid();

select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.check((select count(*) from public.tasks) = 1, 'employee sees only assigned task');
select pg_temp.check((select count(*) from public.notifications where type = 'task_assigned') = 1, 'assignment notification created');
select pg_temp.check((select count(*) from public.activity_log) = 0, 'employee cannot read activity log');

update public.tasks set status = 'in_progress', progress = 40, actual_hours = 3 where id = (select v from ids where k='task1');
select pg_temp.check((select status from public.tasks where id = (select v from ids where k='task1')) = 'in_progress', 'employee updates own task status');

do $$ begin
  update public.tasks set estimated_hours = 1 where id = (select v from ids where k='task1');
  raise exception 'ASSERTION FAILED: employee changed estimate';
exception when insufficient_privilege then raise notice 'ok - employee cannot change estimate';
end $$;

do $$ begin
  insert into public.tasks (company_id, title, created_by) select v, 'Sneaky', auth.uid() from ids where k='acme';
  raise exception 'ASSERTION FAILED: employee created task';
exception when insufficient_privilege then raise notice 'ok - employee cannot create tasks';
end $$;

do $$ begin
  update public.employees set weekly_hours = 1 where id = (select v from ids where k='carol_emp');
  if exists (select 1 from public.employees where id = (select v from ids where k='carol_emp') and weekly_hours = 1) then
    raise exception 'ASSERTION FAILED: employee changed own hours';
  end if;
  raise notice 'ok - employee cannot change hours';
end $$;

insert into public.task_comments (company_id, task_id, author_id, body)
  select (select v from ids where k='acme'), (select v from ids where k='task1'), auth.uid(), 'On it!';

-- Carol can't self-promote
with u as (update public.company_memberships set role = 'owner' where user_id = auth.uid() returning 1) select 1;
select pg_temp.check(public.member_role((select v from ids where k='acme')) = 'employee', 'employee cannot self-promote');

-- Employee privacy: own record only; colleagues by name only
select pg_temp.check((select count(*) from public.employees) = 1, 'employee reads only own employee record');
select pg_temp.check((select count(*) from public.employees where email is not null and user_id <> auth.uid()) = 0, 'employee cannot read colleagues emails');
select pg_temp.check((select count(*) from public.profiles) = 1, 'employee reads only own profile');
select pg_temp.check((select count(*) from public.colleague_directory((select v from ids where k='acme'))) >= 2, 'employee sees colleague names (' || (select string_agg(full_name, ', ') from public.colleague_directory((select v from ids where k='acme'))) || ')');
select pg_temp.check((select count(*) from public.member_names((select v from ids where k='acme'))) >= 2, 'employee sees member display names');
select pg_temp.check((select count(*) from public.colleague_directory((select v from ids where k='globex'))) = 0, 'no names from other companies');

-- Completing a task notifies the creator
update public.tasks set status = 'completed' where id = (select v from ids where k='task1');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.check((select count(*) from public.notifications where type = 'comment') = 1, 'comment notification for creator');
select pg_temp.check((select count(*) from public.profiles where id = '00000000-0000-0000-0000-00000000000c') = 1, 'owner can read team member profile');
select pg_temp.check((select count(*) from public.employees) = (select count(*) from public.colleague_directory((select v from ids where k='acme'))), 'owner reads all employee records');
select pg_temp.check((select count(*) from public.notifications where type = 'task_completed') = 1, 'completion notification for creator');
select pg_temp.check((select completed_at is not null and progress = 100 from public.tasks where id = (select v from ids where k='task1')), 'completion fields set');
select pg_temp.check((select count(*) from public.activity_log) >= 5, 'activity recorded');

-- Dan joins as admin; admins cannot remove the owner ------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select public.accept_invitation('dan-token');
select pg_temp.check(public.is_admin((select v from ids where k='acme')), 'dan is admin');
do $$ begin
  delete from public.company_memberships where user_id = '00000000-0000-0000-0000-00000000000a';
  raise exception 'ASSERTION FAILED: admin removed owner';
exception when insufficient_privilege then raise notice 'ok - owner cannot be removed';
end $$;
do $$ begin
  update public.company_memberships set role = 'owner' where user_id = '00000000-0000-0000-0000-00000000000c';
  raise exception 'ASSERTION FAILED: admin granted owner';
exception when insufficient_privilege then raise notice 'ok - only owner grants owner';
end $$;
do $$ begin
  update public.company_memberships set role = 'admin' where user_id = '00000000-0000-0000-0000-00000000000c';
  raise exception 'ASSERTION FAILED: admin granted admin';
exception when insufficient_privilege then raise notice 'ok - only owner grants admin';
end $$;
do $$ begin
  insert into public.invitations (company_id, email, role, token_hash, invited_by)
    select v, 'eve@acme.test', 'admin', repeat('e', 64), auth.uid() from ids where k='acme';
  raise exception 'ASSERTION FAILED: admin created admin invitation';
exception when insufficient_privilege then raise notice 'ok - only owner invites admins';
end $$;
update public.company_memberships set role = 'manager' where user_id = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check((select role from public.company_memberships where user_id = '00000000-0000-0000-0000-00000000000c') = 'manager', 'admin can promote employee to manager');
update public.company_memberships set role = 'employee' where user_id = '00000000-0000-0000-0000-00000000000c';
with u as (update public.companies set name = 'Renamed' returning 1) select 1;
select pg_temp.check((select name from public.companies where id = (select v from ids where k='acme')) = 'Acme', 'admin cannot edit company profile (owner only)');
update public.company_settings set threshold_high = 85 where company_id = (select v from ids where k='acme');
select pg_temp.check((select threshold_high from public.company_settings where company_id = (select v from ids where k='acme')) = 85, 'admin updates workload settings');

-- Deadline job (service role) -----------------------------------------------------
select pg_temp.as_admin();
update public.tasks set status = 'in_progress' where id = (select v from ids where k='task1');
select pg_temp.check(public.generate_deadline_notifications() >= 1, 'deadline job runs');
select pg_temp.check(public.generate_deadline_notifications() >= 1, 'deadline job idempotent');
select pg_temp.check((select count(*) from public.notifications where type = 'overdue' and company_id = (select v from ids where k='acme')) = 1, 'one overdue notification (deduped)');

create or replace function pg_temp.expect_error(stmt text, pattern text, msg text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    if sqlerrm like pattern then raise notice 'ok - %', msg; return; end if;
    raise exception 'ASSERTION FAILED: % (got: %)', msg, sqlerrm;
  end;
  raise exception 'ASSERTION FAILED: % (no error)', msg;
end $$;
-- Several job titles and departments ------------------------------------------
select pg_temp.as_admin();
insert into public.departments (company_id, name) select v, n from ids, unnest(array['Finance', 'Ops']) n where k = 'acme';
insert into ids select 'finance', id from public.departments where name = 'Finance' and company_id = (select v from ids where k='acme');
insert into ids select 'ops', id from public.departments where name = 'Ops' and company_id = (select v from ids where k='acme');
insert into ids select 'third', id from public.employees where full_name = 'Third Person' and company_id = (select v from ids where k='acme');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update public.employees set job_titles = array['Co-founder', 'CFO'] where id = (select v from ids where k='carol_emp');
select pg_temp.check((select job_title from public.employees where id = (select v from ids where k='carol_emp')) = 'Co-founder, CFO', 'several titles shown as one line');
update public.employees set job_title = 'Analyst' where id = (select v from ids where k='third');
select pg_temp.check((select job_titles from public.employees where id = (select v from ids where k='third')) = array['Analyst'], 'single title still works');
select pg_temp.expect_error(format('update public.employees set job_titles = array[%L,%L,%L,%L,%L,%L] where id = %L', 'a','b','c','d','e','f', (select v from ids where k='third')), '%employees_job_titles_check%', 'at most 5 titles');

insert into public.employee_departments (company_id, employee_id, department_id)
  select (select v from ids where k='acme'), (select v from ids where k='carol_emp'), (select v from ids where k='finance');
select pg_temp.check((select count(*) from public.employee_departments where employee_id = (select v from ids where k='carol_emp')) = 2, 'carol in Marketing (main) and Finance');
update public.employees set department_id = (select v from ids where k='ops') where id = (select v from ids where k='third');
select pg_temp.check(exists (select 1 from public.employee_departments where employee_id = (select v from ids where k='third') and department_id = (select v from ids where k='ops')), 'main department is always a membership');

-- Removing the main department promotes another one
delete from public.employee_departments where employee_id = (select v from ids where k='carol_emp') and department_id = (select v from ids where k='dept');
select pg_temp.check((select department_id from public.employees where id = (select v from ids where k='carol_emp')) = (select v from ids where k='finance'), 'another department becomes main');

-- Carol becomes a manager scoped to Finance
select pg_temp.as_admin();
update public.company_memberships set role = 'manager' where user_id = '00000000-0000-0000-0000-00000000000c';
insert into public.manager_scopes (company_id, user_id, department_id)
  select v, '00000000-0000-0000-0000-00000000000c', (select v from ids where k='finance') from ids where k = 'acme';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
update public.employees set weekly_hours = 21 where id = (select v from ids where k='third');
select pg_temp.check((select weekly_hours from public.employees where id = (select v from ids where k='third')) <> 21, 'scoped manager cannot edit someone outside their departments');
select pg_temp.expect_error(format('insert into public.employee_departments (company_id, employee_id, department_id) values (%L, %L, %L)', (select v from ids where k='acme'), (select v from ids where k='third'), (select v from ids where k='finance')), '%row-level security%', 'scoped manager cannot add an outsider to their department');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.employee_departments (company_id, employee_id, department_id)
  select (select v from ids where k='acme'), (select v from ids where k='third'), (select v from ids where k='finance');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
update public.employees set weekly_hours = 21 where id = (select v from ids where k='third');
select pg_temp.check((select weekly_hours from public.employees where id = (select v from ids where k='third')) = 21, 'scoped manager can edit someone whose second department they manage');
insert into public.employee_time_off (company_id, employee_id, start_date, end_date)
  select (select v from ids where k='acme'), (select v from ids where k='third'), current_date + 30, current_date + 31;
select pg_temp.check((select count(*) from public.employee_time_off where employee_id = (select v from ids where k='third')) = 1, 'scoped manager adds time off via second department');
select pg_temp.as_admin();
delete from public.manager_scopes where user_id = '00000000-0000-0000-0000-00000000000c';
update public.company_memberships set role = 'employee' where user_id = '00000000-0000-0000-0000-00000000000c';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.check((select count(*) from public.employee_departments) = 1, 'employee sees only own departments');
select pg_temp.as_admin();

-- Promo codes -------------------------------------------------------------------
grant all on ids to authenticated;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_error(format('select public.redeem_promo_code(%L, %L)', (select v from ids where k='acme'), 'IQ2027'), 'PROMO_FORBIDDEN%', 'employee cannot redeem');
select pg_temp.expect_error('select 1 from public.promo_codes', '%permission denied%', 'clients cannot read promo codes');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.expect_error(format('select public.redeem_promo_code(%L, %L)', (select v from ids where k='acme'), 'IQ2027'), 'PROMO_FORBIDDEN%', 'admin (not owner) cannot redeem');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error(format('select public.redeem_promo_code(%L, %L)', (select v from ids where k='acme'), 'IQ2027'), 'PROMO_FORBIDDEN%', 'other company''s owner cannot redeem');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_error(format('select public.redeem_promo_code(%L, %L)', (select v from ids where k='acme'), 'NOPE123'), 'PROMO_INVALID%', 'unknown code rejected');
select pg_temp.check((select plan from public.redeem_promo_code((select v from ids where k='acme'), ' iq2027 ')) = 'business', 'owner redeems IQ2027 (case/space-insensitive)');
select pg_temp.check((select status = 'promo' and plan = 'business' and seat_limit = 150 and project_limit is null
                        and current_period_end between now() + interval '89 days' and now() + interval '93 days'
                      from public.subscriptions where company_id = (select v from ids where k='acme')), 'acme on Business promo for 3 months');
select pg_temp.expect_error(format('select public.redeem_promo_code(%L, %L)', (select v from ids where k='acme'), 'IQ2027'), 'PROMO_USED%', 'same code cannot be used twice');
select pg_temp.check((select count(*) from public.promo_redemptions) = 1, 'owner sees own redemption');
select pg_temp.expect_error(format('insert into public.promo_redemptions (company_id, code, plan, ends_at) values (%L, %L, %L, now())', (select v from ids where k='acme'), 'IQ2027', 'business'), '%permission denied%', 'clients cannot write redemptions');
select pg_temp.expect_error('select public.expire_promotions()', '%permission denied%', 'clients cannot run expiry');

-- Promo lifts the seat limit while active ...
insert into public.employees (company_id, full_name, weekly_hours)
  select v, 'Promo Hire ' || g, 40 from ids, generate_series(1, 3) g where k = 'acme';
select pg_temp.check((select count(*) from public.employees where company_id = (select v from ids where k='acme') and status = 'active') > 3, 'promo allows more than 3 employees');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select count(*) from public.promo_redemptions) = 0, 'other company cannot see redemptions');

-- ... and once it ends the workspace is Free again, even before the daily job runs.
select pg_temp.as_admin();
update public.subscriptions set current_period_end = now() - interval '1 minute' where company_id = (select v from ids where k='acme');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_error(format('insert into public.employees (company_id, full_name, weekly_hours) values (%L, %L, 40)', (select v from ids where k='acme'), 'Too Many'), 'SEAT_LIMIT%', 'ended promo falls back to Free seat limit');
select pg_temp.as_admin();
select pg_temp.check(public.expire_promotions() >= 1, 'expiry job runs');
select pg_temp.check((select plan = 'free' and status = 'active' and seat_limit = 3 and project_limit = 2 from public.subscriptions where company_id = (select v from ids where k='acme')), 'expired promo written back to Free');

-- Limited codes
insert into public.promo_codes (code, plan, months, max_redemptions) values ('TESTONCE', 'growth', 1, 1);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select plan from public.redeem_promo_code((select v from ids where k='globex'), 'testonce')) = 'growth', 'limited code redeemed');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_error(format('select public.redeem_promo_code(%L, %L)', (select v from ids where k='acme'), 'TESTONCE'), 'PROMO_INVALID%', 'used-up code rejected');
select pg_temp.as_admin();

-- Co-owners ---------------------------------------------------------------------
select pg_temp.as_admin();
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-00000000000e', 'erin@acme.test', '{"full_name":"Erin Cofounder"}', 'authenticated', 'authenticated');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.expect_error(
  format('insert into public.invitations (company_id, email, role, token_hash, invited_by) values (%L, %L, %L, %L, auth.uid())',
         (select v from ids where k='acme'), 'erin@acme.test', 'owner', repeat('f', 64)),
  '%row-level security%', 'an administrator cannot invite a co-owner');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
create temp table seats_before on commit drop as select public.seats_used((select v from ids where k='acme')) n;
grant select on seats_before to authenticated;
insert into public.invitations (company_id, email, role, token_hash, invited_by)
  select v, 'erin@acme.test', 'owner', encode(sha256(convert_to('erin-token', 'UTF8')), 'hex'), auth.uid() from ids where k='acme';
select pg_temp.check(true, 'owner invites a co-owner');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
-- Acme is at or over its Free seat limit here, but owners don't need a seat.
select pg_temp.check(public.accept_invitation('erin-token') = (select v from ids where k='acme'), 'co-owner accepts even when seats are full');
select pg_temp.check(public.is_owner((select v from ids where k='acme')), 'erin is an owner');
select pg_temp.check(exists (select 1 from public.employees where user_id = '00000000-0000-0000-0000-00000000000e'), 'co-owner gets an employee record');
select pg_temp.check(public.seats_used((select v from ids where k='acme')) = (select n from seats_before), 'co-owner does not use a seat');
select pg_temp.expect_error(
  $q$update public.company_memberships set role = 'manager' where user_id = '00000000-0000-0000-0000-00000000000a'$q$,
  '%founder%', 'a co-owner cannot demote the founder');
select pg_temp.expect_error(
  $q$delete from public.company_memberships where user_id = '00000000-0000-0000-0000-00000000000a'$q$,
  '%founder%', 'a co-owner cannot remove the founder');
delete from public.companies where id = (select v from ids where k='acme');
select pg_temp.check(exists (select 1 from public.companies where id = (select v from ids where k='acme')), 'a co-owner cannot delete the workspace');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.expect_error(
  $q$update public.company_memberships set role = 'manager' where user_id = '00000000-0000-0000-0000-00000000000e'$q$,
  'Only an owner%', 'an administrator cannot demote a co-owner');
select pg_temp.expect_error(
  $q$delete from public.company_memberships where user_id = '00000000-0000-0000-0000-00000000000e'$q$,
  'Only an owner%', 'an administrator cannot remove a co-owner');
select pg_temp.expect_error(
  $q$update public.company_memberships set role = 'owner' where user_id = '00000000-0000-0000-0000-00000000000c'$q$,
  'Only an owner%', 'an administrator cannot make someone a co-owner');

select pg_temp.as_admin();
update public.subscriptions set seat_limit = (select n from seats_before) where company_id = (select v from ids where k='acme');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_error(
  $q$update public.company_memberships set role = 'manager' where user_id = '00000000-0000-0000-0000-00000000000e'$q$,
  'SEAT_LIMIT%', 'demoting a co-owner needs a free seat');
select pg_temp.as_admin();
update public.subscriptions set seat_limit = 100 where company_id = (select v from ids where k='acme');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update public.company_memberships set role = 'manager' where user_id = '00000000-0000-0000-0000-00000000000e';
select pg_temp.check(public.seats_used((select v from ids where k='acme')) = (select n from seats_before) + 1, 'a demoted co-owner uses a seat again');
update public.company_memberships set role = 'owner' where user_id = '00000000-0000-0000-0000-00000000000e';
select pg_temp.check((select role from public.company_memberships where user_id = '00000000-0000-0000-0000-00000000000e') = 'owner', 'an owner can make a member a co-owner');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
delete from public.company_memberships where user_id = '00000000-0000-0000-0000-00000000000e';
select pg_temp.as_admin();
select pg_temp.check(not exists (select 1 from public.company_memberships where user_id = '00000000-0000-0000-0000-00000000000e'), 'a co-owner can leave');

-- Anonymous access ----------------------------------------------------------------
set local role anon;
do $$ begin
  perform 1 from public.companies;
  raise exception 'ASSERTION FAILED: anon read companies';
exception when insufficient_privilege then raise notice 'ok - anon cannot read tables';
end $$;

-- Company deletion cascades even though the owner membership is protected ---------
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
delete from public.companies where id = (select v from ids where k='globex');
select pg_temp.as_admin();
select pg_temp.check(not exists (select 1 from public.companies where name = 'Globex'), 'owner can delete company (cascade)');

\echo 'ALL SECURITY TESTS PASSED'
rollback;
