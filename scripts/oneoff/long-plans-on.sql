-- LONG-PLANS: turns on the 3, 6 and 12-month plans (PLANS-01, `long_plans`), with a line in the audit log.
-- On production it needs Muheez's explicit yes. Run it after 24 December's release is live and its checks have passed.
-- Nobody is charged by this: members can choose a longer plan from their next payment, or at their first one.
-- It stops, and changes nothing, unless the four prices are the ones Muheez agreed. A second run changes nothing.
-- To turn them off again: long-plans-off.sql.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_prices text := (select string_agg(p.interval_months || ':' || p.amount_kobo || p.currency, ' ' order by p.interval_months)
                      from public.member_plans p where p.space_id = v_space and (p.active or p.offered));
begin
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270222550000') then
    raise exception 'LONG-PLANS: the release of 24 December is not live yet';
  end if;
  if v_prices is distinct from '1:500000NGN 3:1350000NGN 6:2600000NGN 12:5000000NGN' then
    raise exception 'LONG-PLANS: the prices are not the agreed ones: %', coalesce(v_prices, 'none');
  end if;
  if not exists (select 1 from public.platform_flags where key = 'long_plans') then
    raise exception 'LONG-PLANS: the switch is missing';
  end if;
  update public.platform_flags set enabled = true, reason = 'On: 3, 6 and 12-month plans (Muheez, 24 Dec)', updated_at = now()
   where key = 'long_plans' and not enabled;
  if found then
    insert into public.audit_log (space_id, actor_id, action, target_table, details)
    values (v_space, null, 'platform_flag.set', 'platform_flags',
            jsonb_build_object('key', 'long_plans', 'from', false, 'to', true, 'reason', 'Muheez, 24 Dec', 'by', 'one-off'));
  end if;
  if not public.feature_enabled('long_plans', v_space) then
    raise exception 'LONG-PLANS: still off for WMT: its own switch (feature_flags) says off';
  end if;
end $$;
commit;
select public.feature_enabled('long_plans', (select id from public.spaces where slug = 'wmt')) as longer_plans_on,
       (select count(*) from public.member_plans p join public.spaces s on s.id = p.space_id where s.slug = 'wmt' and p.offered) as longer_plans_offered,
       (select count(*) from public.subscriptions where next_plan_id is not null and status in ('active', 'past_due')) as members_moving_to_one,
       (select count(*) from public.audit_log where action = 'platform_flag.set' and details ->> 'key' = 'long_plans') as audit_lines;
