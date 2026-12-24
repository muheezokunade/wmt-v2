-- LONG-PLANS: turns the 3, 6 and 12-month plans off again (`long_plans`), with a line in the audit log.
-- On production it needs Muheez's explicit yes. It works at any time, and a second run changes nothing.
-- Off, nobody can choose one, and a move somebody has chosen but not paid for is ignored: they pay their own plan. It isn't
-- forgotten: it counts again if the plans go back on. Anyone who has already paid keeps every month they paid for, and their
-- plan still renews at its own price.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
begin
  update public.platform_flags set enabled = false, reason = 'Off again: 3, 6 and 12-month plans (Muheez)', updated_at = now()
   where key = 'long_plans' and enabled;
  if found then
    insert into public.audit_log (space_id, actor_id, action, target_table, details)
    values (v_space, null, 'platform_flag.set', 'platform_flags',
            jsonb_build_object('key', 'long_plans', 'from', true, 'to', false, 'reason', 'Muheez', 'by', 'one-off'));
  end if;
  if public.feature_enabled('long_plans', v_space) then raise exception 'LONG-PLANS: still on'; end if;
end $$;
commit;
select public.feature_enabled('long_plans', (select id from public.spaces where slug = 'wmt')) as longer_plans_on,
       (select count(*) from public.subscriptions where next_plan_id is not null and status in ('active', 'past_due')) as members_had_chosen_one,
       (select count(*) from public.subscriptions s join public.member_plans p on p.id = s.plan_id where p.interval_months > 1 and s.status not in ('ended', 'cancelled')) as members_on_one,
       (select count(*) from public.audit_log where action = 'platform_flag.set' and details ->> 'key' = 'long_plans') as audit_lines;
