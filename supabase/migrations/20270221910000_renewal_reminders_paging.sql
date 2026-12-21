-- M-renewals (Fable audit, 21 Dec): AP-08 (#295, 20270221141000_ap08_producers.sql) made the day-before renewal
-- reminder walk active subscriptions a page of 500 at a time, from a checkpoint kept in private.producer_progress,
-- so one large Space can't starve the next and a sweep resumes where it stopped. PLANS-01
-- (20270221570000_plans01_long_plans.sql) and AUD2-09 (20270221620000_aud2_09_long_plan_week_notice.sql) rewrote
-- private.renewal_reminders() from an older text and dropped that join, so every tick read every due subscription.
-- This puts the join back on the day-before loop, exactly as AP-08 had it. The week's notice for long plans (AUD2-09)
-- has its own window, which private.producer_page doesn't cover, and keeps its once-per-renewal dedupe key.
do $migration$
declare
  definition text := pg_get_functiondef('private.renewal_reminders()'::regprocedure);
  anchor text := 'from public.subscriptions s';
begin
  if position('producer_page' in definition) > 0 then
    raise exception 'M-renewals: renewal_reminders already pages; update this migration';
  end if;
  -- The day-before loop comes first, then AUD2-09's week's notice. Fail rather than guess if that has changed.
  if array_length(string_to_array(definition, anchor), 1) is distinct from 3
     or position('interval ''36 hours''' in definition) > position('interval_months > 1' in definition) then
    raise exception 'M-renewals: renewal_reminders has changed; update this migration';
  end if;
  execute regexp_replace(definition, anchor, anchor || ' join private.producer_page(''renewal'') page on page.source_id = s.id');
end
$migration$;
