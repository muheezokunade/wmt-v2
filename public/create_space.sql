-- public.create_space(p_name text, p_rules jsonb, p_fee_kobo bigint, p_trial_days integer, p_invite_uses integer)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221520000_mt01_create_space.sql

CREATE OR REPLACE FUNCTION public.create_space(p_name text, p_rules jsonb, p_fee_kobo bigint DEFAULT 0, p_trial_days integer DEFAULT 0, p_invite_uses integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
