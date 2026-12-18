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
