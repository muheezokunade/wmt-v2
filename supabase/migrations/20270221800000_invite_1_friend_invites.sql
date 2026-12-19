-- INVITE-1 (Reviewer's plan, #27, 19 Dec): Invite a friend. 50 coins to the inviter once, when the friend's first
-- membership payment succeeds; none for inviting yourself, an existing or moved member, or a payment refunded in full.
--
-- 1. space_settings.friend_invites: off by default, on for WMT.
-- 2. friend_codes: one code per member per Space (8 characters, no lookalikes), made on first ask.
-- 3. friend_invites: who invited whom, recorded once, at the friend's first join (the first inviter wins).
-- 4. join_space(p_code, p_friend): the app passes the kept code at her first join.
-- 5. register_website_season(..., p_friend): the website form keeps the code too, for admins to see.
-- 6. The award and its reversal run in a trigger on payments, so the payments path itself is unchanged:
--    success of her first membership payment pays the inviter; a full refund or chargeback of that payment takes it
--    back, forgiving what the inviter has already spent (the Reviewer's choice (a)).
-- 7. my_friend_invites / my_friend_link for the member; admin_friend_invites for owners and admins (read-only).

-- 1. The switch ------------------------------------------------------------------------------------------------------
alter table public.space_settings add column friend_invites boolean not null default false;
update public.space_settings s set friend_invites = true
  from public.spaces sp where sp.id = s.space_id and sp.slug = 'wmt';

-- The reward, in one place (Muheez to confirm 50).
create function private.friend_reward()
returns integer
language sql
immutable
set search_path = ''
as $$ select 50 $$;
revoke execute on function private.friend_reward() from public, anon, authenticated;

-- 2. Codes ------------------------------------------------------------------------------------------------------------
create table public.friend_codes (
  space_id    uuid not null references public.spaces (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  code        text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  created_at  timestamptz not null default now(),
  primary key (space_id, user_id)
);
alter table public.friend_codes enable row level security;
revoke all on public.friend_codes from public, anon, authenticated;
grant select on public.friend_codes to authenticated;
create policy friend_codes_own on public.friend_codes for select to authenticated
  using (user_id = (select private.current_user_id()));

-- 3. Who invited whom ---------------------------------------------------------------------------------------------------
create table public.friend_invites (
  id           uuid primary key default gen_random_uuid(),
  space_id     uuid not null references public.spaces (id) on delete cascade,
  inviter_id   uuid not null references public.profiles (id) on delete cascade,
  invitee_id   uuid not null references public.profiles (id) on delete cascade,
  joined_at    timestamptz not null default now(),
  status       text not null default 'joined' check (status in ('joined', 'paid', 'refunded')),
  payment_id   uuid references public.payments (id) on delete set null,
  rewarded_at  timestamptz,
  refunded_at  timestamptz,
  unique (space_id, invitee_id),
  check (inviter_id <> invitee_id)
);
create index friend_invites_inviter on public.friend_invites (space_id, inviter_id);
alter table public.friend_invites enable row level security;
revoke all on public.friend_invites from public, anon, authenticated;
grant select on public.friend_invites to authenticated;
-- The inviter sees her own invites; owners and admins see their Space's. Writes go through the functions below.
create policy friend_invites_select on public.friend_invites for select to authenticated
  using (inviter_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));

-- 4. Recording an invite at the first join --------------------------------------------------------------------------------
create function private.record_friend_invite(p_space uuid, p_invitee uuid, p_code text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_inviter uuid;
  v_id uuid;
begin
  if v_code !~ '^[A-HJ-NP-Z2-9]{8}$' then return false; end if;
  if not coalesce((select friend_invites from public.space_settings where space_id = p_space), false) then return false; end if;
  select user_id into v_inviter from public.friend_codes where space_id = p_space and code = v_code;
  -- An unknown code, a code from another Space, or her own: the join still works; no inviter is recorded.
  if v_inviter is null or v_inviter = p_invitee then return false; end if;
  if not exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = v_inviter and m.status = 'active') then
    return false;
  end if;
  -- A member moved from the old app isn't a new friend.
  if exists (select 1 from migration.id_map i where i.new_id = p_invitee) then return false; end if;
  insert into public.friend_invites (space_id, inviter_id, invitee_id) values (p_space, v_inviter, p_invitee)
  on conflict (space_id, invitee_id) do nothing
  returning id into v_id;
  if v_id is null then return false; end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, p_invitee, 'friend_invite.joined', 'friend_invites', v_id, jsonb_build_object('inviter_id', v_inviter));
  return true;
end;
$$;
revoke execute on function private.record_friend_invite(uuid, uuid, text) from public, anon, authenticated;

-- join_space, as F19-R1 left it, with the friend's code recorded at a first join (not a rejoin).
drop function public.join_space(text);
create function public.join_space(p_code text, p_friend text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_invite public.invites%rowtype;
  v_space_status text;
  v_member_status text;
  v_membership_id uuid;
  v_role public.space_role;
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;

  select * into v_invite from public.invites where code = p_code for update;
  if not found or v_invite.revoked_at is not null then
    raise exception 'invite_not_found';
  end if;
  if v_invite.expires_at is not null and v_invite.expires_at <= now() then
    raise exception 'invite_expired';
  end if;

  select status into v_space_status from public.spaces where id = v_invite.space_id;
  if v_space_status is distinct from 'active' then
    raise exception 'space_closed';
  end if;

  select id, status into v_membership_id, v_member_status
    from public.memberships
   where space_id = v_invite.space_id and user_id = v_user
     for update;

  -- Opening the link again is harmless and does not use up the invite.
  if v_member_status = 'active' then
    return v_invite.space_id;
  end if;
  if v_member_status = 'removed' then
    raise exception 'removed';
  end if;
  if v_invite.max_uses is not null and v_invite.use_count >= v_invite.max_uses then
    raise exception 'invite_used_up';
  end if;

  -- F19-R1: a role above member comes only from an invite an owner of this Space made, and who is
  -- still its owner. An admin's invite, or one whose maker was demoted or has gone, joins as a member.
  v_role := case
    when v_invite.role = 'member' then 'member'::public.space_role
    when v_invite.created_by is not null and exists (
      select 1 from public.memberships m
       where m.space_id = v_invite.space_id and m.user_id = v_invite.created_by
         and m.status = 'active' and m.role = 'owner') then v_invite.role
    else 'member'::public.space_role
  end;

  if v_member_status = 'left' then
    update public.memberships
       set status = 'active', role = v_role
     where id = v_membership_id;
  else
    insert into public.memberships (space_id, user_id, role)
    values (v_invite.space_id, v_user, v_role)
    returning id into v_membership_id;
    -- INVITE-1: only a first join records who invited her.
    perform private.record_friend_invite(v_invite.space_id, v_user, p_friend);
  end if;

  update public.invites set use_count = use_count + 1 where id = v_invite.id;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (
    v_invite.space_id, v_user, 'membership.join', 'memberships', v_membership_id,
    jsonb_build_object('invite_id', v_invite.id, 'role', v_role, 'invite_role', v_invite.role, 'rejoined', v_member_status = 'left')
  );

  return v_invite.space_id;
end;
$$;
revoke execute on function public.join_space(text, text) from public, anon;
grant execute on function public.join_space(text, text) to authenticated;

-- 5. The website form keeps the code ------------------------------------------------------------------------------------
alter table public.website_registrations add column friend_code text check (friend_code is null or friend_code ~ '^[A-HJ-NP-Z2-9]{8}$');

drop function public.register_website_season(text, text, text, text, text[]);
create function public.register_website_season(p_season text, p_name text, p_email text, p_whatsapp text, p_focus text[],
                                               p_friend text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_space uuid;
  v_email text := lower(btrim(p_email));
  v_name text := btrim(p_name);
  v_friend text := upper(btrim(coalesce(p_friend, '')));
begin
  select case when count(*) = 1 then min(sp.id::text)::uuid end into v_space
    from public.spaces sp join public.space_settings ss on ss.space_id = sp.id
   where sp.status = 'active' and p_season = any (ss.open_seasons);
  if v_space is null then
    raise exception 'season_unavailable' using errcode = '22023';
  end if;
  if v_name is null or length(v_name) not between 1 and 80
    or v_email is null or length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    or p_whatsapp is null or p_whatsapp !~ '^\+[1-9][0-9]{7,14}$'
    or coalesce(cardinality(p_focus),0) not between 1 and 10
    or array_ndims(p_focus) is distinct from 1
    or exists (select 1 from unnest(p_focus) v where v is null or v not in ('Pray on time','Qur’an','Fitness','Study','Career','Business','Finances','Family','Sleep','Character'))
    or (select count(distinct v) from unnest(p_focus) v) <> cardinality(p_focus)
  then raise exception 'invalid_registration' using errcode = '22023';
  end if;
  -- INVITE-1: a friend's code is kept only if it's a real code in that Space; anything else is dropped quietly.
  if v_friend !~ '^[A-HJ-NP-Z2-9]{8}$' or not exists (select 1 from public.friend_codes c where c.space_id = v_space and c.code = v_friend) then
    v_friend := null;
  end if;
  -- Public submitters get the same response whether or not an email has already registered.
  insert into public.website_registrations (space_id,season,first_name,email,whatsapp,focus,friend_code)
  values (v_space,p_season,v_name,v_email,p_whatsapp,p_focus,v_friend)
  on conflict (space_id,season,email) do nothing;
end $$;
-- Unchanged: only the rate-limited registration Worker (service role) may call it.
revoke execute on function public.register_website_season(text,text,text,text,text[],text) from public, anon, authenticated;
grant execute on function public.register_website_season(text,text,text,text,text[],text) to service_role;

-- 6. The award and its reversal --------------------------------------------------------------------------------------------
create function private.friend_invite_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.friend_invites;
  v_reward integer := private.friend_reward();
  v_balance integer;
  v_short integer;
  v_forgiveness_id uuid;
  v_day date := (private.rules_now() at time zone 'Africa/Lagos')::date;
  v_name text;
begin
  if new.kind <> 'membership' or new.user_id is null or new.status is not distinct from old.status then
    return new;
  end if;

  if new.status = 'success' then
    select * into v_inv from public.friend_invites
     where space_id = new.space_id and invitee_id = new.user_id and status = 'joined' for update;
    if v_inv.id is null then return new; end if;
    -- Her first membership payment only: any other paid (or since reversed) one means this isn't it.
    if exists (select 1 from public.payments q
                where q.space_id = new.space_id and q.user_id = new.user_id and q.kind = 'membership'
                  and q.id <> new.id and q.status in ('success', 'reversed')) then
      return new;
    end if;
    -- The inviter must still be an active member to be paid.
    if not exists (select 1 from public.memberships m where m.space_id = new.space_id and m.user_id = v_inv.inviter_id and m.status = 'active') then
      return new;
    end if;
    perform private.settle('coin_ledger', new.space_id, v_inv.inviter_id, 'invite:' || new.user_id, v_reward,
                           'A friend you invited joined', v_day);
    update public.friend_invites set status = 'paid', payment_id = new.id, rewarded_at = private.rules_now() where id = v_inv.id;
    select nullif(btrim(first_name), '') into v_name from public.profiles where id = new.user_id;
    perform private.queue_notification(new.space_id, v_inv.inviter_id, 'system',
      coalesce(v_name, 'Your friend') || ' paid: +' || v_reward || ' coins',
      'Thank you for bringing ' || coalesce(v_name, 'them') || ' to We Move Tomorrow.',
      '/you/invite', 'invite:' || new.user_id);
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (new.space_id, null, 'friend_invite.rewarded', 'friend_invites', v_inv.id,
            jsonb_build_object('payment_id', new.id, 'coins', v_reward, 'inviter_id', v_inv.inviter_id));
    return new;
  end if;

  if new.status = 'reversed' and old.status = 'success' then
    select * into v_inv from public.friend_invites where payment_id = new.id and status = 'paid' for update;
    if v_inv.id is null then return new; end if;
    -- Choice (a): take back what's there and forgive the rest, so her balance never goes below 0.
    v_balance := private.lock_coin_balance(new.space_id, v_inv.inviter_id);
    v_short := greatest(0, v_reward - greatest(v_balance, 0));
    if v_short > 0 then
      insert into public.coin_ledger (space_id, user_id, amount, reason, key, day)
      values (new.space_id, v_inv.inviter_id, v_short, 'Forgiven: coins already spent', 'invite:' || new.user_id || ':f1', v_day)
      on conflict (space_id, user_id, key) do nothing
      returning id into v_forgiveness_id;
      if v_forgiveness_id is not null then
        insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
        values (new.space_id, null, 'coins.forgiven', 'coin_ledger', v_forgiveness_id,
                jsonb_build_object('key', 'invite:' || new.user_id, 'amount', v_short));
      end if;
    end if;
    perform private.settle('coin_ledger', new.space_id, v_inv.inviter_id, 'invite:' || new.user_id, 0,
                           'Your friend''s payment was refunded', v_day);
    update public.friend_invites set status = 'refunded', refunded_at = private.rules_now() where id = v_inv.id;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (new.space_id, null, 'friend_invite.reversed', 'friend_invites', v_inv.id,
            jsonb_build_object('payment_id', new.id, 'forgiven', v_short));
  end if;
  return new;
end;
$$;
revoke execute on function private.friend_invite_payment() from public, anon, authenticated;
create trigger payments_friend_invite after update of status on public.payments
  for each row execute function private.friend_invite_payment();

-- 7. What she and the admins see -------------------------------------------------------------------------------------------
-- Her invites, read-only: whether the Space has them on, her code (if made), the reward and her friends.
create function public.my_friend_invites(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'on', coalesce((select friend_invites from public.space_settings where space_id = p_space), false),
    'code', (select code from public.friend_codes where space_id = p_space and user_id = v_user),
    'reward', private.friend_reward(),
    'friends', coalesce((
      select jsonb_agg(jsonb_build_object(
               'first_name', coalesce(nullif(btrim(p.first_name), ''), 'A friend'),
               'status', i.status, 'joined_at', i.joined_at, 'rewarded_at', i.rewarded_at)
             order by i.joined_at desc)
        from public.friend_invites i join public.profiles p on p.id = i.invitee_id
       where i.space_id = p_space and i.inviter_id = v_user), '[]'::jsonb));
end;
$$;
revoke execute on function public.my_friend_invites(uuid) from public, anon;
grant execute on function public.my_friend_invites(uuid) to authenticated;

-- Her code, made on first ask (only while the Space has invites on, and only for an active member).
create function public.my_friend_link(p_space uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_code text;
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not coalesce((select friend_invites from public.space_settings where space_id = p_space), false) then
    raise exception 'friend_invites_off' using errcode = '42501';
  end if;
  select code into v_code from public.friend_codes where space_id = p_space and user_id = v_user;
  if v_code is not null then return v_code; end if;
  for attempt in 1..8 loop
    v_bytes := extensions.gen_random_bytes(8);
    v_code := '';
    for i in 0..7 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    begin
      insert into public.friend_codes (space_id, user_id, code) values (p_space, v_user, v_code);
      return v_code;
    exception when unique_violation then
      -- Her row made by a second tab at the same moment: use it. A clash with someone else's code: try again.
      select code into v_code from public.friend_codes where space_id = p_space and user_id = v_user;
      if v_code is not null then return v_code; end if;
    end;
  end loop;
  raise exception 'no_code' using errcode = 'P0001';
end;
$$;
revoke execute on function public.my_friend_link(uuid) from public, anon;
grant execute on function public.my_friend_link(uuid) to authenticated;

-- Owners and admins: every invite in the Space, and website registrations that came with a code. Read-only.
create function public.admin_friend_invites(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_role(p_space, '{owner,admin}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'reward', private.friend_reward(),
    'invites', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', i.id,
               'inviter', coalesce(nullif(btrim(a.first_name), ''), 'Member'),
               'friend', coalesce(nullif(btrim(b.first_name), ''), 'Member'),
               'status', i.status, 'joined_at', i.joined_at, 'rewarded_at', i.rewarded_at, 'refunded_at', i.refunded_at,
               'coins', coalesce((select sum(l.amount) from public.coin_ledger l
                                   where l.space_id = i.space_id and l.user_id = i.inviter_id
                                     and (l.key = 'invite:' || i.invitee_id or l.key like 'invite:' || i.invitee_id || ':c%')), 0))
             order by i.joined_at desc)
        from public.friend_invites i
        join public.profiles a on a.id = i.inviter_id
        join public.profiles b on b.id = i.invitee_id
       where i.space_id = p_space), '[]'::jsonb),
    'registrations', coalesce((
      select jsonb_agg(jsonb_build_object(
               'first_name', r.first_name, 'season', r.season, 'created_at', r.created_at,
               'inviter', coalesce(nullif(btrim(p.first_name), ''), 'Member'))
             order by r.created_at desc)
        from public.website_registrations r
        join public.friend_codes c on c.space_id = r.space_id and c.code = r.friend_code
        join public.profiles p on p.id = c.user_id
       where r.space_id = p_space), '[]'::jsonb));
end;
$$;
revoke execute on function public.admin_friend_invites(uuid) from public, anon;
grant execute on function public.admin_friend_invites(uuid) to authenticated;
