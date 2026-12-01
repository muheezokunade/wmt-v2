-- D-07: Buddy Families of ten and buddy pairs (07 App Spec C8; DEC-15, DEC-16, DEC-25).
--
--   - A family holds up to 10 members; brothers and sisters can share a family (DEC-25).
--   - Buddy pairs inside a family are always the same gender (DEC-25). A member has one buddy.
--   - Support buddies are extra links in a family and never owe a voice note (DEC-16).
--   - When a member leaves a family, that family loses access the next day (C8).
--   - Family members see each other's goals and days only after the member consents on its
--     own screen (DEC-15; the screen is D-11): profiles.family_visibility_at.
-- Owners and admins build families through the functions below; every change is audited.

alter table public.profiles add column family_visibility_at timestamptz;   -- DEC-15 consent, set by D-11
grant update (family_visibility_at) on public.profiles to authenticated;

create table public.buddy_families (
  id           uuid primary key default gen_random_uuid(),
  space_id     uuid not null references public.spaces (id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 2 and 40),
  created_at   timestamptz not null default now(),
  archived_at  timestamptz,
  constraint buddy_families_id_space_key unique (id, space_id),
  constraint buddy_families_name_key unique (space_id, name)
);

create table public.buddy_family_members (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null,
  family_id   uuid not null,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  joined_on   date not null,
  left_on     date,                                    -- the first day they are no longer in it
  created_at  timestamptz not null default now(),
  foreign key (family_id, space_id) references public.buddy_families (id, space_id) on delete cascade,
  constraint family_member_dates check (left_on is null or left_on > joined_on)
);
-- One current family per member per Space.
create unique index buddy_family_members_current on public.buddy_family_members (space_id, user_id) where left_on is null;
create index buddy_family_members_family_idx on public.buddy_family_members (family_id) where left_on is null;

create table public.buddy_pairs (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null,
  family_id   uuid not null,
  member_a    uuid not null references public.profiles (id) on delete cascade,
  member_b    uuid not null references public.profiles (id) on delete cascade,
  kind        text not null default 'buddy' check (kind in ('buddy', 'support')),
  started_on  date not null,
  ended_on    date,
  created_at  timestamptz not null default now(),
  foreign key (family_id, space_id) references public.buddy_families (id, space_id) on delete cascade,
  constraint buddy_pair_order check (member_a < member_b)
);
create index buddy_pairs_family_idx on public.buddy_pairs (family_id) where ended_on is null;

-- Helpers ------------------------------------------------------------------------------------

-- The member's own "today" (DEC-19). The same definition is in the D-01 goals migration;
-- create or replace keeps both safe whichever lands first.
create or replace function private.member_today(p_user uuid default private.current_user_id())
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select (now() at time zone coalesce(
            (select time_zone from public.profiles where id = p_user),
            'Africa/Lagos'))::date
$$;
revoke execute on function private.member_today(uuid) from public, anon;
grant execute on function private.member_today(uuid) to authenticated;

-- The family a member is in today (their own date, DEC-19), if any.
create function private.current_family(p_user uuid, p_space uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.family_id from public.buddy_family_members m
   where m.user_id = p_user and m.space_id = p_space
     and m.joined_on <= private.member_today(p_user)
     and (m.left_on is null or m.left_on > private.member_today(p_user))
   limit 1
$$;

-- True when the signed-in member and p_user are in the same family today.
create function private.shares_family(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.buddy_family_members mine
      join public.buddy_family_members theirs on theirs.family_id = mine.family_id
     where mine.user_id = private.current_user_id()
       and theirs.user_id = p_user
       and (mine.left_on is null or mine.left_on > private.member_today(mine.user_id))
       and (theirs.left_on is null or theirs.left_on > private.member_today(mine.user_id))
  )
$$;

-- What family members may see of p_user's goals and days: only after p_user consented (DEC-15).
create function private.family_can_see(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.shares_family(p_user)
     and exists (select 1 from public.profiles where id = p_user and family_visibility_at is not null)
$$;

create function private.is_family_member(p_family uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.buddy_family_members m
     where m.family_id = p_family and m.user_id = private.current_user_id()
       and (m.left_on is null or m.left_on > private.member_today(m.user_id))
  )
$$;

revoke execute on function private.current_family(uuid, uuid), private.shares_family(uuid),
  private.family_can_see(uuid), private.is_family_member(uuid) from public, anon;
grant execute on function private.shares_family(uuid), private.family_can_see(uuid), private.is_family_member(uuid)
  to authenticated;

-- RLS: a family's members (and the Space's owner and admins) see the family, its members and
-- its pairs. Writes only through the functions below.
alter table public.buddy_families enable row level security;
alter table public.buddy_family_members enable row level security;
alter table public.buddy_pairs enable row level security;
revoke all on public.buddy_families, public.buddy_family_members, public.buddy_pairs from public, anon, authenticated;
grant select on public.buddy_families, public.buddy_family_members, public.buddy_pairs to authenticated;

create policy buddy_families_select on public.buddy_families for select to authenticated
  using (private.is_family_member(id) or private.has_role(space_id, '{owner,admin}'));
create policy buddy_family_members_select on public.buddy_family_members for select to authenticated
  using (private.is_family_member(family_id) or private.has_role(space_id, '{owner,admin}'));
create policy buddy_pairs_select on public.buddy_pairs for select to authenticated
  using (private.is_family_member(family_id) or private.has_role(space_id, '{owner,admin}'));

-- Admin functions ------------------------------------------------------------------------------

create function private.require_admin(p_space uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not private.has_role(p_space, '{owner,admin}') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
end;
$$;

create function private.family_audit(p_space uuid, p_action text, p_target uuid, p_details jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), p_action, 'buddy_families', p_target, p_details)
$$;

create function public.create_family(p_space uuid, p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform private.require_admin(p_space);
  insert into public.buddy_families (space_id, name) values (p_space, btrim(p_name)) returning id into v_id;
  perform private.family_audit(p_space, 'family.create', v_id, jsonb_build_object('name', btrim(p_name)));
  return v_id;
end;
$$;

-- Adds a member from today. Refused: not an active member, already in a family, family full (10).
create function public.add_family_member(p_family uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_space uuid;
begin
  select space_id into v_space from public.buddy_families where id = p_family and archived_at is null;
  if v_space is null then raise exception 'family_not_found'; end if;
  perform private.require_admin(v_space);
  if not exists (select 1 from public.memberships where space_id = v_space and user_id = p_user and status = 'active') then
    raise exception 'not_a_member';
  end if;
  if exists (select 1 from public.buddy_family_members where space_id = v_space and user_id = p_user and left_on is null) then
    raise exception 'already_in_a_family';
  end if;
  if (select count(*) from public.buddy_family_members where family_id = p_family and left_on is null) >= 10 then
    raise exception 'family_full';
  end if;
  insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
  values (v_space, p_family, p_user, private.member_today(p_user));
  perform private.family_audit(v_space, 'family.add_member', p_family, jsonb_build_object('user_id', p_user));
end;
$$;

-- Removes a member: the family keeps access until the end of today and loses it tomorrow (C8).
-- Their buddy pairs end too.
create function public.remove_family_member(p_family uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_space uuid;
  v_tomorrow date := private.member_today(p_user) + 1;
begin
  select space_id into v_space from public.buddy_families where id = p_family;
  if v_space is null then raise exception 'family_not_found'; end if;
  perform private.require_admin(v_space);
  update public.buddy_family_members set left_on = v_tomorrow
   where family_id = p_family and user_id = p_user and left_on is null;
  if not found then raise exception 'not_in_family'; end if;
  update public.buddy_pairs set ended_on = v_tomorrow
   where family_id = p_family and ended_on is null and p_user in (member_a, member_b);
  perform private.family_audit(v_space, 'family.remove_member', p_family, jsonb_build_object('user_id', p_user));
end;
$$;

-- Pairs two members of the same family. 'buddy': same gender only (DEC-25), and each has one
-- buddy, so earlier buddy pairs of either member end. 'support': any two members (DEC-16).
create function public.set_buddy_pair(p_family uuid, p_one uuid, p_two uuid, p_kind text default 'buddy')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_space uuid;
  v_a uuid := least(p_one, p_two);
  v_b uuid := greatest(p_one, p_two);
  v_today date;
  v_gender_a text;
  v_gender_b text;
  v_id uuid;
begin
  select space_id into v_space from public.buddy_families where id = p_family and archived_at is null;
  if v_space is null then raise exception 'family_not_found'; end if;
  perform private.require_admin(v_space);
  if p_kind not in ('buddy', 'support') then raise exception 'bad_kind'; end if;
  if v_a = v_b then raise exception 'same_person'; end if;
  if (select count(*) from public.buddy_family_members
       where family_id = p_family and user_id in (v_a, v_b) and left_on is null) <> 2 then
    raise exception 'not_in_family';
  end if;
  select gender into v_gender_a from public.profiles where id = v_a;
  select gender into v_gender_b from public.profiles where id = v_b;
  if p_kind = 'buddy' and (v_gender_a is null or v_gender_b is null) then raise exception 'gender_unknown'; end if;
  if p_kind = 'buddy' and v_gender_a <> v_gender_b then raise exception 'mixed_gender_buddies'; end if;

  v_today := private.member_today(v_a);
  if p_kind = 'buddy' then
    update public.buddy_pairs set ended_on = v_today
     where family_id = p_family and kind = 'buddy' and ended_on is null
       and (member_a in (v_a, v_b) or member_b in (v_a, v_b));
  end if;
  insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
  values (v_space, p_family, v_a, v_b, p_kind, v_today)
  returning id into v_id;
  perform private.family_audit(v_space, 'family.set_' || p_kind, p_family, jsonb_build_object('member_a', v_a, 'member_b', v_b));
  return v_id;
end;
$$;

revoke execute on function private.require_admin(uuid), private.family_audit(uuid, text, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.create_family(uuid, text), public.add_family_member(uuid, uuid),
  public.remove_family_member(uuid, uuid), public.set_buddy_pair(uuid, uuid, uuid, text) from public, anon;
grant execute on function public.create_family(uuid, text), public.add_family_member(uuid, uuid),
  public.remove_family_member(uuid, uuid), public.set_buddy_pair(uuid, uuid, uuid, text) to authenticated;
