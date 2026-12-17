-- MT-02 (#27, 17 Dec): the owner's settings for their Space, on one page (/admin/space). Off for everyone until the
-- platform flag `owner_settings` is turned on. Owner only, signed in with the second step (private.has_role).
--   * Every change is written to the audit log with what it was and what it became.
--   * The closing time can't be changed at a moment that would close somebody's day at once, or reopen one that has
--     just closed.
--   * A price goes straight in where the Space can charge (MT-01, spaces.charging); anywhere else it's only asked for.
--     Members who already pay keep the price they started on (PAY-07).
--   * Donations for a missed day only where the Space has a price (MT-01's space_fee_guard): a free one never asks.

-- One more allowed name on both flag tables, off, keeping whatever is already allowed. A migration that retypes
-- the whole list wipes out any flag merged after it was written. The coin shop (G-05) makes the same function.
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
select private.allow_feature_flag('owner_settings', 'MT-02: off until Muheez gives owners their settings page');

create function private.assert_owner_settings(p_space uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.has_role(p_space, '{owner}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not public.feature_enabled('owner_settings', p_space) then perform private.feature_refuse('owner_settings'); end if;
end;
$$;
revoke execute on function private.assert_owner_settings(uuid) from public, anon, authenticated;

-- Everything the page shows: the settings, the invite links that still work, and the last 20 changes.
create function public.owner_settings(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.assert_owner_settings(p_space);
  return (
    select jsonb_build_object(
      'name', s.name, 'slug', s.slug, 'charging', s.charging, 'takes_donations', s.takes_donations, 'asked_fee_kobo', s.asked_fee_kobo, 'asked_trial_days', s.asked_trial_days,
      'settings', (select to_jsonb(x) from (
        select c.daily_standard_pct, to_char(c.lock_time, 'HH24:MI') as lock_time, c.miss_reflection_note, c.miss_buddy_note, c.miss_pledge_kobo, c.leave_credits_per_month,
               c.slept_off, c.miss_notes_whatsapp, c.module_quran, c.module_courses, c.module_money, c.membership_fee_kobo, c.trial_days) x),
      'invites', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'code', i.code, 'role', i.role, 'use_count', i.use_count, 'max_uses', i.max_uses, 'expires_at', i.expires_at, 'created_at', i.created_at) order by i.created_at desc), '[]')
                    from public.invites i where i.space_id = s.id and i.revoked_at is null and (i.expires_at is null or i.expires_at > now()) and (i.max_uses is null or i.use_count < i.max_uses)),
      'changes', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'at', l.created_at, 'by', p.first_name, 'action', l.action, 'changed', l.details -> 'changed') order by l.created_at desc, l.id), '[]')
                    from (select * from public.audit_log a where a.space_id = s.id and a.action in ('space_settings.update', 'space.updated', 'invite.made', 'invite.stopped')
                           order by a.created_at desc limit 20) l left join public.profiles p on p.id = l.actor_id))
      from public.spaces s join public.space_settings c on c.space_id = s.id where s.id = p_space);
end;
$$;
revoke execute on function public.owner_settings(uuid) from public, anon;
grant execute on function public.owner_settings(uuid) to authenticated;

-- p_changes holds only what changed, so two open pages can't undo each other's work. A key it doesn't know is refused.
create function public.save_owner_settings(p_space uuid, p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.spaces;
  c public.space_settings;
  n public.space_settings;
  v_now timestamptz := private.rules_now();
  v_name text;
  v_fee bigint;
  v_trial smallint;
  v_open jsonb;
  v_changed jsonb := '{}';
begin
  perform private.assert_owner_settings(p_space);
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}' or exists (
       select 1 from jsonb_object_keys(p_changes) k where k not in ('name', 'daily_standard_pct', 'lock_time', 'miss_reflection_note', 'miss_buddy_note', 'miss_pledge_kobo',
         'leave_credits_per_month', 'slept_off', 'miss_notes_whatsapp', 'module_quran', 'module_courses', 'module_money', 'membership_fee_kobo', 'trial_days')) then
    raise exception 'bad_change' using errcode = '22023';
  end if;
  select * into s from public.spaces where id = p_space for update;
  select * into c from public.space_settings where space_id = p_space for update;

  -- The price: both halves together, whichever one changed.
  if p_changes ?| array['membership_fee_kobo', 'trial_days'] then
    begin
      v_fee := coalesce((p_changes ->> 'membership_fee_kobo')::bigint, s.asked_fee_kobo, c.membership_fee_kobo);
      v_trial := coalesce((p_changes ->> 'trial_days')::smallint, s.asked_trial_days, c.trial_days);
    exception when data_exception then raise exception 'bad_price' using errcode = '22023'; end;
    if v_fee <> 0 and v_fee not between 10000 and 100000000 then raise exception 'bad_price' using errcode = '22023'; end if;
    if v_trial not between 0 and 30 then raise exception 'bad_trial' using errcode = '22023'; end if;
  end if;

  -- Whose day is open now, before the closing time changes.
  if p_changes ? 'lock_time' then
    select jsonb_object_agg(m.user_id || ' ' || d.day, private.lock_at(p_space, m.user_id, d.day) > v_now) into v_open
      from public.memberships m, lateral (select (v_now at time zone private.member_time_zone(p_space, m.user_id))::date - x as day from generate_series(0, 1) x) d
     where m.space_id = p_space and m.status = 'active';
  end if;

  begin
    n := jsonb_populate_record(c, p_changes - array['name', 'membership_fee_kobo', 'trial_days']);
    if p_changes ? 'leave_credits_per_month' and n.leave_credits_per_month is distinct from c.leave_credits_per_month then
      n.leave_credits_max := least(8, 2 * n.leave_credits_per_month);   -- room for the one that can be saved from last month
    end if;
    if v_fee is not null and s.charging = 'allowed' then n.membership_fee_kobo := v_fee; n.trial_days := v_trial; end if;
    if n is distinct from c then
      update public.space_settings x
         set daily_standard_pct = n.daily_standard_pct, lock_time = n.lock_time, miss_reflection_note = n.miss_reflection_note, miss_buddy_note = n.miss_buddy_note,
             miss_pledge_kobo = n.miss_pledge_kobo, leave_credits_per_month = n.leave_credits_per_month, leave_credits_max = n.leave_credits_max, slept_off = n.slept_off,
             miss_notes_whatsapp = n.miss_notes_whatsapp, module_quran = n.module_quran, module_courses = n.module_courses, module_money = n.module_money,
             membership_fee_kobo = n.membership_fee_kobo, trial_days = n.trial_days
       where x.space_id = p_space;   -- space_settings_audit writes down what changed
    end if;
  exception when check_violation or not_null_violation or data_exception then
    raise exception 'bad_change' using errcode = '22023';
  end;
  if v_open is not null and exists (
       select 1 from jsonb_each(v_open) o
        where (private.lock_at(p_space, split_part(o.key, ' ', 1)::uuid, split_part(o.key, ' ', 2)::date) > v_now) is distinct from (o.value)::boolean) then
    raise exception 'closing_now' using errcode = '22023';
  end if;

  if p_changes ? 'name' then
    if regexp_replace(btrim(coalesce(p_changes ->> 'name', '')), '\s+', ' ', 'g') <> s.name then
      v_name := private.space_name(p_changes ->> 'name', s.slug = 'wmt');
      update public.spaces set name = v_name where id = p_space;
      v_changed := v_changed || jsonb_build_object('name', jsonb_build_object('from', s.name, 'to', v_name));
    end if;
  end if;
  if v_fee is not null and s.charging <> 'allowed' and (v_fee, case when v_fee > 0 then v_trial end) is distinct from (coalesce(s.asked_fee_kobo, 0), s.asked_trial_days) then
    update public.spaces set charging = case when v_fee > 0 then 'waiting' else 'off' end, asked_fee_kobo = nullif(v_fee, 0), asked_trial_days = case when v_fee > 0 then v_trial end where id = p_space;
    v_changed := v_changed || jsonb_build_object('asked_fee_kobo', jsonb_build_object('from', s.asked_fee_kobo, 'to', nullif(v_fee, 0)));
  end if;
  if v_changed <> '{}' then
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p_space, private.current_user_id(), 'space.updated', 'spaces', p_space, jsonb_build_object('changed', v_changed));
  end if;
  return public.owner_settings(p_space);
end;
$$;
revoke execute on function public.save_owner_settings(uuid, jsonb) from public, anon;
grant execute on function public.save_owner_settings(uuid, jsonb) to authenticated;

create function public.make_space_invite(p_space uuid, p_uses integer, p_days integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v public.invites;
begin
  perform private.assert_owner_settings(p_space);
  if p_uses is null or p_uses not between 1 and 500 or p_days not between 1 and 365 then raise exception 'bad_invite' using errcode = '22023'; end if;
  insert into public.invites (space_id, created_by, role, max_uses, expires_at)
  values (p_space, private.current_user_id(), 'member', p_uses, now() + make_interval(days => p_days)) returning * into v;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'invite.made', 'invites', v.id, jsonb_build_object('max_uses', p_uses, 'days', p_days));
  return public.owner_settings(p_space);
end;
$$;
revoke execute on function public.make_space_invite(uuid, integer, integer) from public, anon;
grant execute on function public.make_space_invite(uuid, integer, integer) to authenticated;

create function public.stop_space_invite(p_space uuid, p_invite uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.assert_owner_settings(p_space);
  update public.invites set revoked_at = now() where id = p_invite and space_id = p_space and revoked_at is null;
  if found then
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id) values (p_space, private.current_user_id(), 'invite.stopped', 'invites', p_invite);
  end if;
  return public.owner_settings(p_space);
end;
$$;
revoke execute on function public.stop_space_invite(uuid, uuid) from public, anon;
grant execute on function public.stop_space_invite(uuid, uuid) to authenticated;
