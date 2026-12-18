-- MT-04 (#27, 17 Dec): what a Space's plan with the platform allows. Data and limits only: nothing is charged here.
--   * Off everywhere until Muheez turns it on: platform_flags.platform_plans, which this migration adds as off.
--     Only that row turns it on. A missing row is off, and a Space can't switch it for itself.
--   * The prices and limits below are placeholders (placeholder = true, no amount). They are Muheez's to set.
--   * WMT is exempt: it is the platform's own Space.
--   * While on: a Space at its limit takes no new member or admin, and one whose plan has ended takes no new
--     member. Nobody already in is ever removed, and a Space over a lowered limit keeps everyone it has.
--   * Platform operators are owners of the WMT Space who have passed the second sign-in step (F-10). MT-03 and
--     MT-05 use the same rule.
--   * An operator can set the plans and give a Space one while it's off: that's how it is made ready. Nothing is limited
--     until it's on.

-- One more allowed name on both flag tables, off, keeping whatever is already allowed, so this can go in before or after
-- any other flag. The same function as MT-01, MT-02, MT-05 and G-05 make.
create or replace function private.allow_feature_flag(p_key text, p_reason text)
returns void
language plpgsql
set search_path = ''
as $$
declare v_keys text[]; v_list text;
begin
  if p_key !~ '^[a-z][a-z0-9_]{2,40}$' then raise exception 'bad flag name %', p_key; end if;
  select array_agg(m[1] order by m[1]) into v_keys
    from pg_catalog.pg_constraint c, regexp_matches(pg_catalog.pg_get_constraintdef(c.oid), '''([a-z0-9_]+)''', 'g') m
   where c.conname = 'platform_flags_key_check' and c.conrelid = 'public.platform_flags'::regclass;
  if v_keys is null then raise exception 'platform_flags_key_check was not found'; end if;
  if not p_key = any (v_keys) then v_keys := v_keys || p_key; end if;
  select string_agg(quote_literal(k), ', ' order by k) into v_list from unnest(v_keys) k;
  execute 'alter table public.platform_flags drop constraint platform_flags_key_check, add constraint platform_flags_key_check check (key in (' || v_list || '))';
  execute 'alter table public.feature_flags drop constraint feature_flags_key_check, add constraint feature_flags_key_check check (key in (' || v_list || '))';
  insert into public.platform_flags (key, enabled, reason) values (p_key, false, p_reason) on conflict (key) do nothing;
end;
$$;
revoke execute on function private.allow_feature_flag(text, text) from public, anon, authenticated, service_role;
select private.allow_feature_flag('platform_plans', 'MT-04: off until Muheez sets the prices and turns it on');

-- The same rule as MT-05's, so either can go first.
create or replace function private.is_platform_operator()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.spaces s where s.slug = 'wmt' and private.has_role(s.id, '{owner}'))
$$;

create table public.platform_plans (
  key             text primary key check (key ~ '^[a-z][a-z0-9_]{1,30}$'),
  name            text not null check (char_length(btrim(name)) between 2 and 60),
  amount_kobo     bigint check (amount_kobo >= 0),            -- null: no price decided
  currency        text not null default 'NGN' check (currency ~ '^[A-Z]{3}$'),
  interval_months smallint not null default 1 check (interval_months between 1 and 12),
  max_members     integer check (max_members > 0),            -- active people, the owner too; null: no limit
  max_admins      integer check (max_admins >= 0),            -- besides the owner; null: no limit
  placeholder     boolean not null default false,
  active          boolean not null default true,              -- can be given to a Space
  position        smallint not null default 0,
  updated_at      timestamptz not null default now()
);
create trigger platform_plans_updated_at before update on public.platform_plans
  for each row execute function private.set_updated_at();

insert into public.platform_plans (key, name, max_members, max_admins, placeholder, position) values
  ('starter', 'Starter (placeholder)', 30, 2, true, 1),
  ('growth', 'Growth (placeholder)', 150, 5, true, 2);

create table public.space_platform_plans (
  space_id            uuid primary key references public.spaces (id) on delete cascade,
  plan_key            text references public.platform_plans (key),
  status              text not null default 'trialing' check (status in ('trialing', 'active', 'past_due', 'ended')),
  exempt              boolean not null default false,
  current_period_end  timestamptz,
  note                text check (char_length(note) <= 300),
  updated_by          uuid,
  updated_at          timestamptz not null default now(),
  check (exempt or plan_key is not null)
);
create index space_platform_plans_plan on public.space_platform_plans (plan_key);
insert into public.space_platform_plans (space_id, exempt, status, note)
  select id, true, 'active', 'The platform''s own Space' from public.spaces where slug = 'wmt'
  on conflict (space_id) do nothing;

alter table public.platform_plans enable row level security;
alter table public.space_platform_plans enable row level security;
revoke all on public.platform_plans, public.space_platform_plans from public, anon, authenticated;
grant select on public.platform_plans, public.space_platform_plans to authenticated;
grant all on public.platform_plans, public.space_platform_plans to service_role;
-- While it's off, only an operator sees the plans on offer. A Space's own row is its owner's and admins'.
create policy platform_plans_select on public.platform_plans for select to authenticated
  using ((select private.is_platform_operator()) or (active and exists (select 1 from public.platform_flags f where f.key = 'platform_plans' and f.enabled)));
create policy space_platform_plans_select on public.space_platform_plans for select to authenticated
  using ((select private.is_platform_operator()) or private.has_role(space_id, '{owner,admin}'));

-- The limits for a Space now, or no row: switched off, exempt, or no plan given yet.
create function private.space_limits(p_space uuid)
returns table (plan_key text, max_members integer, max_admins integer, ended boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.key, p.max_members, p.max_admins, s.status = 'ended'
    from public.space_platform_plans s
    join public.platform_plans p on p.key = s.plan_key
   where s.space_id = p_space and not s.exempt
     and exists (select 1 from public.platform_flags f where f.key = 'platform_plans' and f.enabled)
$$;

-- However someone becomes active or an admin (an invite, a role change, an import), the limit is checked here.
create function private.memberships_plan_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  l record;
  v_joins boolean := new.status = 'active' and (tg_op = 'INSERT' or old.status <> 'active');
  v_admin boolean := new.status = 'active' and new.role = 'admin' and (tg_op = 'INSERT' or old.status <> 'active' or old.role <> 'admin');
begin
  if not v_joins and not v_admin then return new; end if;
  select * into l from private.space_limits(new.space_id);
  if not found then return new; end if;
  -- One at a time per Space, so two people can't both take the last place.
  perform pg_advisory_xact_lock(hashtextextended('mt04_places:' || new.space_id::text, 0));
  if v_joins and l.ended then
    raise exception 'space_plan_ended' using errcode = 'P0001';
  end if;
  if v_joins and l.max_members is not null
     and (select count(*) from public.memberships where space_id = new.space_id and status = 'active' and id <> new.id) >= l.max_members then
    raise exception 'space_full' using errcode = 'P0001';
  end if;
  if v_admin and l.max_admins is not null
     and (select count(*) from public.memberships where space_id = new.space_id and status = 'active' and role = 'admin' and id <> new.id) >= l.max_admins then
    raise exception 'space_admins_full' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger memberships_plan_guard before insert or update of status, role on public.memberships
  for each row execute function private.memberships_plan_guard();

-- What an owner or admin sees: their plan, what it allows and what they use. Null while it's switched off.
create function public.space_plan(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.has_role(p_space, '{owner,admin}') or private.is_platform_operator()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not private.is_platform_operator() and not exists (select 1 from public.platform_flags where key = 'platform_plans' and enabled) then
    return null;
  end if;
  return (select jsonb_build_object(
      'plan', s.plan_key, 'name', p.name, 'amount_kobo', p.amount_kobo, 'currency', p.currency, 'interval_months', p.interval_months,
      'status', s.status, 'exempt', s.exempt, 'current_period_end', s.current_period_end,
      'max_members', p.max_members, 'max_admins', p.max_admins,
      'members', (select count(*) from public.memberships m where m.space_id = p_space and m.status = 'active'),
      'admins', (select count(*) from public.memberships m where m.space_id = p_space and m.status = 'active' and m.role = 'admin'))
    from public.space_platform_plans s left join public.platform_plans p on p.key = s.plan_key
   where s.space_id = p_space);
end;
$$;

create function public.platform_set_space_plan(p_space uuid, p_plan text, p_status text default 'active', p_period_end timestamptz default null, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.space_platform_plans;
begin
  if not private.is_platform_operator() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.spaces where id = p_space) then raise exception 'space_not_found' using errcode = 'P0001'; end if;
  if p_status is null or p_status not in ('trialing', 'active', 'past_due', 'ended') then raise exception 'invalid_status' using errcode = '22023'; end if;
  if not exists (select 1 from public.platform_plans where key = p_plan and active) then raise exception 'plan_not_found' using errcode = 'P0001'; end if;
  select * into v_old from public.space_platform_plans where space_id = p_space for update;
  if v_old.exempt then raise exception 'space_exempt' using errcode = 'P0001'; end if;
  insert into public.space_platform_plans (space_id, plan_key, status, current_period_end, note, updated_by)
  values (p_space, p_plan, p_status, p_period_end, nullif(btrim(p_note), ''), private.current_user_id())
  on conflict (space_id) do update
    set plan_key = excluded.plan_key, status = excluded.status, current_period_end = excluded.current_period_end,
        note = excluded.note, updated_by = excluded.updated_by, updated_at = now();
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'platform_plan.set', 'space_platform_plans', p_space,
          jsonb_build_object('from', v_old.plan_key, 'from_status', v_old.status, 'to', p_plan, 'status', p_status, 'period_end', p_period_end));
end;
$$;

-- Adds or changes a plan. Changing one here makes it a real one: no longer a placeholder.
create function public.platform_save_plan(p_key text, p_name text, p_amount_kobo bigint, p_interval_months integer, p_max_members integer, p_max_admins integer, p_active boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
begin
  if not private.is_platform_operator() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_amount_kobo is null then raise exception 'price_needed' using errcode = 'P0001'; end if;
  select to_jsonb(p) into v_old from public.platform_plans p where key = p_key for update;
  insert into public.platform_plans (key, name, amount_kobo, interval_months, max_members, max_admins, active)
  values (p_key, btrim(p_name), p_amount_kobo, p_interval_months, p_max_members, p_max_admins, p_active)
  on conflict (key) do update set name = excluded.name, amount_kobo = excluded.amount_kobo, interval_months = excluded.interval_months,
    max_members = excluded.max_members, max_admins = excluded.max_admins, active = excluded.active, placeholder = false;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (null, private.current_user_id(), 'platform_plan.saved', 'platform_plans', null,
          jsonb_build_object('key', p_key, 'from', v_old, 'amount_kobo', p_amount_kobo, 'max_members', p_max_members, 'max_admins', p_max_admins, 'active', p_active));
end;
$$;

revoke execute on function private.space_limits(uuid), private.memberships_plan_guard() from public, anon, authenticated;
revoke execute on function private.is_platform_operator() from public, anon;
grant execute on function private.is_platform_operator() to authenticated;
revoke execute on function public.space_plan(uuid), public.platform_set_space_plan(uuid, text, text, timestamptz, text),
  public.platform_save_plan(text, text, bigint, integer, integer, integer, boolean) from public, anon;
grant execute on function public.space_plan(uuid), public.platform_set_space_plan(uuid, text, text, timestamptz, text),
  public.platform_save_plan(text, text, bigint, integer, integer, integer, boolean) to authenticated;
