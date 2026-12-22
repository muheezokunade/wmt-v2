-- public.platform_spaces()
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221540000_mt05_platform_console.sql

CREATE OR REPLACE FUNCTION public.platform_spaces()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_plans jsonb := '{}';
begin
  if not private.is_platform_operator() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not public.feature_enabled('platform_console') then perform private.feature_refuse('platform_console'); end if;
  -- The plan each Space has with the platform, once MT-04 is in.
  if to_regclass('public.space_platform_plans') is not null then
    execute $q$ select coalesce(jsonb_object_agg(space_id, case when exempt then 'exempt' else plan_key || ' · ' || status end), '{}') from public.space_platform_plans $q$ into v_plans;
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', s.id, 'name', s.name, 'slug', s.slug, 'status', s.status, 'created_at', s.created_at, 'paused_at', s.paused_at, 'is_wmt', s.slug = 'wmt',
             'owner', (select jsonb_build_object('first_name', p.first_name, 'email', u.email) from public.memberships m join public.profiles p on p.id = m.user_id
                         join auth.users u on u.id = m.user_id where m.space_id = s.id and m.role = 'owner' and m.status = 'active'),
             'members', (select count(*) from public.memberships m where m.space_id = s.id and m.status = 'active'),
             'active_week', (select count(distinct d.owner_id) from public.task_days d where d.space_id = s.id and d.done and d.day > (private.rules_now())::date - 7),
             'paying', (select count(*) from public.subscriptions x where x.space_id = s.id and x.status in ('active', 'past_due') and x.current_period_end is not null),
             'deciding', (select count(*) from public.subscriptions x where x.space_id = s.id and x.status = 'trialing' and x.under_notice),
             'notice_days', (select c.price_notice_days from public.space_settings c where c.space_id = s.id),
             'charging', s.charging, 'fee_kobo', (select c.membership_fee_kobo from public.space_settings c where c.space_id = s.id),
             'asked_fee_kobo', s.asked_fee_kobo, 'asked_trial_days', s.asked_trial_days, 'plan', v_plans ->> s.id::text,
             'last', (select jsonb_build_object('action', l.action, 'reason', l.details ->> 'reason', 'at', l.created_at) from public.audit_log l
                       where l.space_id = s.id and l.action like 'platform.%' order by l.created_at desc limit 1)
           ) order by s.slug <> 'wmt', (s.charging = 'waiting') desc, s.created_at desc), '[]')
      from public.spaces s);
end;
$function$;
