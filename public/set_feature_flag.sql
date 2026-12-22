-- public.set_feature_flag(p_space uuid, p_key text, p_enabled boolean, p_reason text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221128000_f13_feature_flags.sql
--   20270221197000_f19_r5_platform_pause.sql
--   20270221610000_aud2_08_missing_switch_off.sql

CREATE OR REPLACE FUNCTION public.set_feature_flag(p_space uuid, p_key text, p_enabled boolean, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_old boolean;
begin
  if p_space is null or not private.has_role(p_space, '{owner}') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- AUD2-08: on only where the team has it on for every Space; a missing row counts as off.
  if p_enabled and not exists (select 1 from public.platform_flags p where p.key = p_key and p.enabled) then
    raise exception 'platform_paused' using errcode = '42501', detail = p_key,
      hint = 'The team has paused this for every Space. You can turn it back on once that pause ends.';
  end if;
  select enabled into v_old from public.feature_flags where key = p_key and space_id = p_space;
  insert into public.feature_flags (space_id, key, enabled, reason, updated_by)
  values (p_space, p_key, p_enabled, p_reason, private.current_user_id())
  on conflict (space_id, key) do update set enabled = excluded.enabled, reason = excluded.reason, updated_by = excluded.updated_by, updated_at = now();
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'feature_flag.set', 'feature_flags', null,
          jsonb_build_object('key', p_key, 'from', v_old, 'to', p_enabled, 'reason', p_reason));
end $function$;
