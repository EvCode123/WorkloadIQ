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
