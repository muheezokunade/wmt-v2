-- AUD2-07c (Reviewer, 18 Dec): since AUD2-07 an owner changes her Space's rules only through save_owner_settings.
-- It now takes the rest of what she may change, so none of it needs SQL: the time zone (and whether members keep their
-- own), quiet hours, built-in prayers, and the community, seasons, shop and certificates modules. Owner only and behind
-- the owner settings switch, as before. A new time zone moves the closing time, so it gets the same "closing now"
-- check as lock_time. owner_settings() returns the new values too.

create or replace function public.owner_settings(p_space uuid)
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
               c.slept_off, c.miss_notes_whatsapp, c.module_quran, c.module_courses, c.module_money, c.membership_fee_kobo, c.trial_days,
               -- AUD2-07c: the rest an owner may change.
               c.default_time_zone, c.use_member_time_zone, to_char(c.quiet_start, 'HH24:MI') as quiet_start, to_char(c.quiet_end, 'HH24:MI') as quiet_end,
               c.salah_built_in, c.module_community, c.module_seasons, c.module_shop, c.module_certificates) x),
      'invites', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'code', i.code, 'role', i.role, 'use_count', i.use_count, 'max_uses', i.max_uses, 'expires_at', i.expires_at, 'created_at', i.created_at) order by i.created_at desc), '[]')
                    from public.invites i where i.space_id = s.id and i.revoked_at is null and (i.expires_at is null or i.expires_at > now()) and (i.max_uses is null or i.use_count < i.max_uses)),
      'changes', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'at', l.created_at, 'by', p.first_name, 'action', l.action, 'changed', l.details -> 'changed') order by l.created_at desc, l.id), '[]')
                    from (select * from public.audit_log a where a.space_id = s.id and a.action in ('space_settings.update', 'space.updated', 'invite.made', 'invite.stopped')
                           order by a.created_at desc limit 20) l left join public.profiles p on p.id = l.actor_id))
      from public.spaces s join public.space_settings c on c.space_id = s.id where s.id = p_space);
end;
$$;

create or replace function public.save_owner_settings(p_space uuid, p_changes jsonb)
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
         'leave_credits_per_month', 'slept_off', 'miss_notes_whatsapp', 'module_quran', 'module_courses', 'module_money', 'membership_fee_kobo', 'trial_days',
         -- AUD2-07c: the rest, so nothing an owner may change needs SQL.
         'default_time_zone', 'use_member_time_zone', 'quiet_start', 'quiet_end', 'salah_built_in',
         'module_community', 'module_seasons', 'module_shop', 'module_certificates')) then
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

  -- AUD2-07c: a time zone has to be a real one.
  if p_changes ? 'default_time_zone' and (jsonb_typeof(p_changes -> 'default_time_zone') <> 'string'
       or not private.is_valid_time_zone(p_changes ->> 'default_time_zone')) then
    raise exception 'bad_change' using errcode = '22023';
  end if;

  -- Whose day is open now, before the closing time changes. A new time zone moves the closing time too.
  if p_changes ?| array['lock_time', 'default_time_zone', 'use_member_time_zone'] then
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
             membership_fee_kobo = n.membership_fee_kobo, trial_days = n.trial_days,
             default_time_zone = n.default_time_zone, use_member_time_zone = n.use_member_time_zone, quiet_start = n.quiet_start,
             quiet_end = n.quiet_end, salah_built_in = n.salah_built_in, module_community = n.module_community,
             module_seasons = n.module_seasons, module_shop = n.module_shop, module_certificates = n.module_certificates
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
