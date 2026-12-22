-- public.owner_settings(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221530000_mt02_owner_settings.sql
--   20270221670000_aud2_07c_owner_settings_rest.sql

CREATE OR REPLACE FUNCTION public.owner_settings(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
