-- F-05 Spaces core (01 Engineering Design 5 and 6).
--
-- Platform tables: profiles, spaces, space_settings, memberships, invites, audit_log.
-- Every table has row-level security on. Policies use only the helpers in the
-- private schema, and those reach the signed-in user only through
-- private.current_user_id() (F-11: sign-in stays swappable).
--
-- Automatic API access for new tables is off on both projects, so every grant
-- below is explicit. anon gets nothing. Writes not granted here (creating a
-- Space, joining by invite, transferring ownership) come later as functions.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- Enums ----------------------------------------------------------------------

-- 01 5.3. platform_admin is WMT staff, not a role inside a Space.
create type public.space_role as enum ('owner', 'admin', 'mentor', 'moderator', 'member');

-- Helpers that need no tables -------------------------------------------------

-- The one place that reads the signed-in user (F-11).
create function private.current_user_id()
returns uuid
language sql
stable
set search_path = ''
as $$
  select auth.uid()
$$;

create function private.is_valid_time_zone(tz text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from pg_catalog.pg_timezone_names where name = tz)
$$;

create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- profiles: one per person, global (01 6) ----------------------------------------

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  first_name  text check (char_length(btrim(first_name)) between 1 and 40),
  gender      text check (gender in ('brother', 'sister')),          -- same-gender buddies (DEC-25)
  adult_confirmed_at timestamptz,                                    -- 18+ (DEC-26)
  time_zone   text not null default 'Africa/Lagos'                   -- member's own zone (DEC-19)
              check (private.is_valid_time_zone(time_zone)),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();

-- Every new sign-in gets an empty profile; the member fills it in at onboarding.
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- spaces ------------------------------------------------------------------------

create table public.spaces (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique
              check (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),     -- app.wemovetomorrow.com/s/{slug} (01 5.2)
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  status      text not null default 'active'
              check (status in ('active', 'suspended', 'archived')),
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);

-- space_settings: what an owner can change (01 5.4) ----------------------------------
-- Defaults are the "WMT value" column of 01 5.4. F-10 checks the WMT row
-- against 07 App Spec; changes taking effect from the next day come with the
-- day engine (D-03).

create table public.space_settings (
  space_id                  uuid primary key references public.spaces (id) on delete cascade,
  default_time_zone         text not null default 'Africa/Lagos'
                            check (private.is_valid_time_zone(default_time_zone)),
  use_member_time_zone      boolean not null default true,            -- DEC-19
  lock_time                 time not null default '23:00'
                            check (lock_time >= '20:00' or lock_time <= '02:00'),
  daily_standard_pct        smallint not null default 80 check (daily_standard_pct between 50 and 100),
  non_negotiable_miss_is_missed_day boolean not null default true,
  miss_reflection_note      boolean not null default true,
  miss_buddy_note           boolean not null default true,
  miss_pledge_kobo          bigint check (miss_pledge_kobo > 0),      -- null: no pledge
  miss_pledge_due_hours     smallint not null default 72 check (miss_pledge_due_hours between 1 and 720),
  leave_credits_per_month   smallint not null default 1 check (leave_credits_per_month between 0 and 4),
  leave_credits_max         smallint not null default 2 check (leave_credits_max between 0 and 8),
  standin_pardon            boolean not null default true,
  membership_fee_kobo       bigint not null default 0 check (membership_fee_kobo >= 0),
  trial_days                smallint not null default 0 check (trial_days between 0 and 30),
  module_community          boolean not null default true,
  module_quran              boolean not null default true,
  module_courses            boolean not null default true,
  module_money              boolean not null default true,
  module_seasons            boolean not null default true,
  module_shop               boolean not null default true,
  module_certificates       boolean not null default true,
  updated_at                timestamptz not null default now()
);

create trigger space_settings_updated_at before update on public.space_settings
  for each row execute function private.set_updated_at();

-- memberships ----------------------------------------------------------------------

create table public.memberships (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null references public.spaces (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  role        public.space_role not null default 'member',
  status      text not null default 'active' check (status in ('active', 'left', 'removed')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  -- Leading user_id: the index every policy helper reads (01 5.5).
  constraint memberships_user_space_key unique (user_id, space_id)
);

create index memberships_space_idx on public.memberships (space_id);
-- One owner per Space (01 5.3).
create unique index memberships_one_owner on public.memberships (space_id)
  where role = 'owner' and status = 'active';

create trigger memberships_updated_at before update on public.memberships
  for each row execute function private.set_updated_at();

-- invites ------------------------------------------------------------------------

create table public.invites (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null references public.spaces (id) on delete cascade,
  code        text not null unique
              default translate(encode(extensions.gen_random_bytes(12), 'base64'), '+/', '-_'),
  role        public.space_role not null default 'member' check (role <> 'owner'),
  max_uses    integer check (max_uses > 0),                           -- null: no limit
  use_count   integer not null default 0 check (use_count >= 0),
  expires_at  timestamptz,                                            -- null: never
  revoked_at  timestamptz,
  created_by  uuid default private.current_user_id() references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);

create index invites_space_idx on public.invites (space_id);

-- audit_log: append-only (01 5.4, 11) ---------------------------------------------
-- No foreign keys, so deleting an account or a Space never rewrites history.

create table public.audit_log (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid,                                                   -- null: platform event
  actor_id    uuid,                                                   -- null: system
  action      text not null,
  target_table text,
  target_id   uuid,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

create index audit_log_space_idx on public.audit_log (space_id, created_at desc);

create function private.audit_log_is_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_log is append-only' using errcode = '42501';
end;
$$;

create trigger audit_log_no_update before update or delete on public.audit_log
  for each row execute function private.audit_log_is_append_only();
create trigger audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function private.audit_log_is_append_only();

-- Records a change to a Space table. TG_ARGV[0] names the column holding the
-- row's id (space_settings has no id column of its own).
create function private.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_row jsonb := to_jsonb(old);
  new_row jsonb := to_jsonb(new);
  changed jsonb;
begin
  select coalesce(jsonb_object_agg(key, jsonb_build_object('from', old_row -> key, 'to', value)), '{}'::jsonb)
    into changed
    from jsonb_each(new_row)
   where key <> 'updated_at' and value is distinct from old_row -> key;

  if changed = '{}'::jsonb then
    return new;
  end if;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (
    (new_row ->> 'space_id')::uuid,
    private.current_user_id(),
    tg_table_name || '.update',
    tg_table_name,
    (new_row ->> tg_argv[0])::uuid,
    jsonb_build_object('changed', changed)
  );
  return new;
end;
$$;

create trigger space_settings_audit after update on public.space_settings
  for each row execute function private.audit_row_change('space_id');
create trigger memberships_audit after update on public.memberships
  for each row execute function private.audit_row_change('id');

-- Policy helpers (01 5.5) ------------------------------------------------------------
-- security definer so they can read memberships without recursing through its
-- own policies. They only ever answer about the signed-in user.

create function private.is_member(p_space_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
     where m.space_id = p_space_id
       and m.user_id = private.current_user_id()
       and m.status = 'active'
  )
$$;

create function private.has_role(p_space_id uuid, p_roles public.space_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
     where m.space_id = p_space_id
       and m.user_id = private.current_user_id()
       and m.status = 'active'
       and m.role = any (p_roles)
  )
$$;

-- True when the signed-in user and p_user_id are both active in some Space.
create function private.shares_space(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.memberships mine
      join public.memberships theirs on theirs.space_id = mine.space_id
     where mine.user_id = private.current_user_id()
       and mine.status = 'active'
       and theirs.user_id = p_user_id
       and theirs.status = 'active'
  )
$$;

-- Functions are executable by PUBLIC by default; open only the policy helpers.
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function
  private.current_user_id(),
  private.is_valid_time_zone(text),
  private.is_member(uuid),
  private.has_role(uuid, public.space_role[]),
  private.shares_space(uuid)
to authenticated;

-- Row-level security ------------------------------------------------------------

alter table public.profiles       enable row level security;
alter table public.spaces         enable row level security;
alter table public.space_settings enable row level security;
alter table public.memberships    enable row level security;
alter table public.invites        enable row level security;
alter table public.audit_log      enable row level security;

revoke all on public.profiles, public.spaces, public.space_settings,
              public.memberships, public.invites, public.audit_log
  from public, anon, authenticated;

-- profiles: you, and people you share a Space with. You edit only your own.
grant select on public.profiles to authenticated;
grant update (first_name, gender, adult_confirmed_at, time_zone) on public.profiles to authenticated;

create policy profiles_select on public.profiles for select to authenticated
  using (id = (select private.current_user_id()) or private.shares_space(id));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select private.current_user_id()))
  with check (id = (select private.current_user_id()));

-- spaces: members see their Spaces. Creating one comes later as a function.
grant select on public.spaces to authenticated;

create policy spaces_select on public.spaces for select to authenticated
  using (private.is_member(id));

-- space_settings: members read; the owner changes the rules (01 5.3), logged.
grant select on public.space_settings to authenticated;
grant update (
  default_time_zone, use_member_time_zone, lock_time, daily_standard_pct,
  non_negotiable_miss_is_missed_day, miss_reflection_note, miss_buddy_note,
  miss_pledge_kobo, miss_pledge_due_hours, leave_credits_per_month, leave_credits_max,
  standin_pardon, membership_fee_kobo, trial_days,
  module_community, module_quran, module_courses, module_money,
  module_seasons, module_shop, module_certificates
) on public.space_settings to authenticated;

create policy space_settings_select on public.space_settings for select to authenticated
  using (private.is_member(space_id));
create policy space_settings_update on public.space_settings for update to authenticated
  using (private.has_role(space_id, '{owner}'))
  with check (private.has_role(space_id, '{owner}'));

-- memberships: members see who is in their Space. Owner and admins change
-- roles and status, never to or from owner (ownership transfer is its own flow).
grant select on public.memberships to authenticated;
grant update (role, status) on public.memberships to authenticated;

create policy memberships_select on public.memberships for select to authenticated
  using (private.is_member(space_id));
create policy memberships_update on public.memberships for update to authenticated
  using (private.has_role(space_id, '{owner,admin}') and role <> 'owner')
  with check (private.has_role(space_id, '{owner,admin}') and role <> 'owner');

-- invites: owner and admins create, see and revoke them.
grant select on public.invites to authenticated;
grant insert (space_id, role, max_uses, expires_at) on public.invites to authenticated;
grant update (revoked_at) on public.invites to authenticated;

create policy invites_select on public.invites for select to authenticated
  using (private.has_role(space_id, '{owner,admin}'));
create policy invites_insert on public.invites for insert to authenticated
  with check (private.has_role(space_id, '{owner,admin}')
              and created_by = (select private.current_user_id()));
create policy invites_update on public.invites for update to authenticated
  using (private.has_role(space_id, '{owner,admin}'))
  with check (private.has_role(space_id, '{owner,admin}'));

-- audit_log: owner and admins read their Space's log. Rows are written only by
-- the security definer triggers above.
grant select on public.audit_log to authenticated;

create policy audit_log_select on public.audit_log for select to authenticated
  using (space_id is not null and private.has_role(space_id, '{owner,admin}'));
