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
