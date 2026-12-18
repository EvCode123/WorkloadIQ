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
