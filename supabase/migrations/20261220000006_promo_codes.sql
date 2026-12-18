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
