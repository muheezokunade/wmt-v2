-- MT-01 (#27, 17 Dec): a member starts their own Space: name, rules, price, invite link. Everything is made in one go
-- or nothing is. Off for everyone until the platform flag `create_space` is turned on.
--   * Whoever makes it is its owner. Up to 3 Spaces each.
--   * It starts free. Every Space's payments land in WMT's one Paystack account (Dec-55), so a price the owner asks
--     for waits until a platform operator allows it (MT-05); until then the Space can't set a fee any other way.
--     Spaces that exist already, WMT included, aren't affected.
--   * A free Space never asks for missed-day donations (Muheez, #27, 17 Dec): nobody in one can owe money. They can be
--     turned on once it has a price, and go off again, with any still owed, if it goes back to free. WMT isn't affected.
--   * The invite link is for members only, and stops working after the number of people asked for.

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
select private.allow_feature_flag('create_space', 'MT-01: off until Muheez lets members start Spaces');

-- allowed: can charge its members (every Space until now). off: free. waiting: free, and has asked for a price.
alter table public.spaces add column charging text not null default 'allowed' check (charging in ('allowed', 'off', 'waiting'));
alter table public.spaces add column asked_fee_kobo bigint check (asked_fee_kobo between 10000 and 100000000);
alter table public.spaces add column asked_trial_days smallint check (asked_trial_days between 0 and 30);
alter table public.spaces add constraint spaces_asked_price check ((charging = 'waiting') = (asked_fee_kobo is not null) and (asked_fee_kobo is null) = (asked_trial_days is null));

-- Whether it may ask for a donation after a missed day: only with a price, except WMT.
alter table public.spaces add column takes_donations boolean not null default true;
update public.spaces s set takes_donations = false where s.slug <> 'wmt' and not exists (select 1 from public.space_settings c where c.space_id = s.id and c.membership_fee_kobo > 0);
update public.space_settings c set miss_pledge_kobo = null from public.spaces s where s.id = c.space_id and not s.takes_donations and c.miss_pledge_kobo is not null;
update public.miss_items i set status = 'void', voided_at = now() from public.spaces s where s.id = i.space_id and not s.takes_donations and i.kind = 'donation' and i.status = 'open';

-- The owner can change the fee and the donation directly (F-05), so both rules are kept here and not only on the screens.
create function private.space_fee_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare s public.spaces;
begin
  select * into s from public.spaces where id = new.space_id;
  if new.membership_fee_kobo > 0 and (tg_op = 'INSERT' or new.membership_fee_kobo is distinct from old.membership_fee_kobo)
     and s.charging <> 'allowed' then
    raise exception 'charging_not_allowed' using errcode = '42501';
  end if;
  if s.slug = 'wmt' then return new; end if;
  if new.membership_fee_kobo > 0 then
    update public.spaces set takes_donations = true where id = s.id and not takes_donations;
  elsif tg_op = 'UPDATE' and old.membership_fee_kobo > 0 then
    update public.spaces set takes_donations = false where id = s.id;
    new.miss_pledge_kobo := null;
    update public.miss_items set status = 'void', voided_at = now() where space_id = s.id and kind = 'donation' and status = 'open';
  elsif new.miss_pledge_kobo is not null and not s.takes_donations then
    raise exception 'donations_off' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function private.space_fee_guard() from public, anon, authenticated;
create trigger space_settings_fee_guard before insert or update of membership_fee_kobo, miss_pledge_kobo on public.space_settings
  for each row execute function private.space_fee_guard();

-- A Space's name, tidied, or the reason it can't be used. Nobody else's Space can pass for WMT's own.
create function private.space_name(p_name text, p_is_wmt boolean default false)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_plain text := regexp_replace(lower(v_name), '[^a-z0-9]', '', 'g');
begin
  if char_length(v_name) not between 3 and 60 then raise exception 'bad_name' using errcode = '22023'; end if;
  if not p_is_wmt and (v_plain like 'wemovetomorrow%' or v_plain ~ '^wmt(official|app|team|admin|support)?[0-9]*$') then
    raise exception 'name_taken' using errcode = '22023';
  end if;
  return v_name;
end;
$$;
revoke execute on function private.space_name(text, boolean) from public, anon, authenticated;

-- An address from the name: "Ihsan Circle, Lagos" is ihsan-circle-lagos.
create function private.slug_from(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when char_length(s) >= 3 then s else 'space' || case when s = '' then '' else '-' || s end end
    from (select rtrim(left(trim(both '-' from regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g')), 34), '-') as s) x
$$;
revoke execute on function private.slug_from(text) from public, anon, authenticated;

-- p_rules: daily_standard_pct, lock_time, miss_reflection_note, miss_buddy_note and
-- leave_credits_per_month. Anything else in it is refused, so a typo doesn't quietly become a default.
create function public.create_space(p_name text, p_rules jsonb, p_fee_kobo bigint default 0, p_trial_days integer default 0, p_invite_uses integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_name text;
  v_base text;
  v_space public.spaces;
  v_code text;
  v_why text;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not public.feature_enabled('create_space') then perform private.feature_refuse('create_space'); end if;
  v_name := private.space_name(p_name);
  if p_rules is null or jsonb_typeof(p_rules) <> 'object'
     or exists (select 1 from jsonb_object_keys(p_rules) k where k not in ('daily_standard_pct', 'lock_time', 'miss_reflection_note', 'miss_buddy_note', 'leave_credits_per_month')) then
    raise exception 'bad_rules' using errcode = '22023';
  end if;
  if p_fee_kobo is null or (p_fee_kobo <> 0 and p_fee_kobo not between 10000 and 100000000) then raise exception 'bad_price' using errcode = '22023'; end if;
  if p_trial_days is null or p_trial_days not between 0 and 30 then raise exception 'bad_trial' using errcode = '22023'; end if;
  if p_invite_uses is null or p_invite_uses not between 1 and 500 then raise exception 'bad_invite' using errcode = '22023'; end if;

  -- One at a time for each person, so two taps can't pass the limit or make two.
  perform pg_advisory_xact_lock(hashtextextended('create_space:' || v_user::text, 0));
  if (select count(*) from public.spaces where created_by = v_user and status <> 'archived') >= 3 then
    raise exception 'too_many_spaces' using errcode = '22023';
  end if;

  v_base := private.slug_from(v_name);
  for i in 1 .. 12 loop
    begin
      insert into public.spaces (slug, name, created_by, takes_donations, charging, asked_fee_kobo, asked_trial_days)
      values (v_base || case when i = 1 then '' else '-' || substr(md5(gen_random_uuid()::text), 1, 4) end, v_name, v_user, false,
              case when p_fee_kobo > 0 then 'waiting' else 'off' end, nullif(p_fee_kobo, 0), case when p_fee_kobo > 0 then p_trial_days end)
      returning * into v_space;
      exit;
    exception
      when unique_violation then null;
      when raise_exception then
        -- MT-08 keeps some addresses back. Add something to this one rather than refuse the name.
        get stacked diagnostics v_why = message_text;
        if v_why <> 'slug_reserved' then raise; end if;
    end;
  end loop;
  if v_space.id is null then raise exception 'no_address_left' using errcode = 'P0001'; end if;

  begin
    insert into public.space_settings (space_id, default_time_zone, daily_standard_pct, lock_time, miss_reflection_note, miss_buddy_note, leave_credits_per_month, leave_credits_max)
    values (v_space.id, coalesce((select time_zone from public.profiles where id = v_user), 'Africa/Lagos'),
            coalesce((p_rules ->> 'daily_standard_pct')::smallint, 80), coalesce((p_rules ->> 'lock_time')::time, '23:00'),
            coalesce((p_rules ->> 'miss_reflection_note')::boolean, true), coalesce((p_rules ->> 'miss_buddy_note')::boolean, true),
            coalesce((p_rules ->> 'leave_credits_per_month')::smallint, 1),
            least(8, 2 * coalesce((p_rules ->> 'leave_credits_per_month')::smallint, 1)));
  exception when check_violation or data_exception then
    raise exception 'bad_rules' using errcode = '22023';
  end;
  insert into public.memberships (space_id, user_id, role) values (v_space.id, v_user, 'owner');
  insert into public.invites (space_id, created_by, role, max_uses) values (v_space.id, v_user, 'member', p_invite_uses) returning code into v_code;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space.id, v_user, 'space.created', 'spaces', v_space.id,
          jsonb_build_object('slug', v_space.slug, 'rules', p_rules, 'asked_fee_kobo', nullif(p_fee_kobo, 0), 'invite_uses', p_invite_uses));
  return jsonb_build_object('space_id', v_space.id, 'slug', v_space.slug, 'code', v_code, 'charging', v_space.charging);
end;
$$;
revoke execute on function public.create_space(text, jsonb, bigint, integer, integer) from public, anon;
grant execute on function public.create_space(text, jsonb, bigint, integer, integer) to authenticated;
