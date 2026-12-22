-- public.platform_charging(p_space uuid, p_allow boolean, p_reason text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221540000_mt05_platform_console.sql

CREATE OR REPLACE FUNCTION public.platform_charging(p_space uuid, p_allow boolean, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.spaces := private.platform_space(p_space, p_reason);
begin
  if p_allow then
    if s.charging <> 'waiting' then raise exception 'nothing_asked' using errcode = 'P0001'; end if;
    update public.spaces set charging = 'allowed', asked_fee_kobo = null, asked_trial_days = null where id = p_space;
    update public.space_settings set membership_fee_kobo = s.asked_fee_kobo, trial_days = s.asked_trial_days where space_id = p_space;
    perform private.platform_did(p_space, 'platform.charging_allowed', p_reason, 'Your price is approved',
      s.name || ' now costs ' || private.money_text(s.asked_fee_kobo, 'NGN') || ' a month for anyone who joins. The people already in it have '
        || (select price_notice_days from public.space_settings where space_id = p_space) || ' days to choose.', jsonb_build_object('fee_kobo', s.asked_fee_kobo));
  else
    if s.charging = 'off' then raise exception 'nothing_asked' using errcode = 'P0001'; end if;
    if s.charging = 'allowed' and exists (select 1 from public.subscriptions where space_id = p_space and status not in ('ended', 'cancelled') and current_period_end is not null) then
      raise exception 'has_paying_members' using errcode = 'P0001';
    end if;
    update public.spaces set charging = 'off', asked_fee_kobo = null, asked_trial_days = null where id = p_space;
    update public.space_settings set membership_fee_kobo = 0, trial_days = 0 where space_id = p_space and membership_fee_kobo > 0;
    perform private.platform_did(p_space, 'platform.charging_refused', p_reason, 'Your price wasn’t approved', s.name || ' stays free: ' || btrim(p_reason) || '.');
  end if;
  return public.platform_spaces();
end;
$function$;
