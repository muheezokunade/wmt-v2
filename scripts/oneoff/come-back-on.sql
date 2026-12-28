-- COME-BACK on (20270223016000): from today (Lagos), a miss can be brought back by the 3 good days after it. Run once, on
-- the night the Reviewer names, after the app with the card is live. Misses before today stay as they are. Counts and
-- dates only. The way back: come-back-off.sql (asleep again: nothing is brought back from then on, and streaks that
-- had come back drop to the days since their miss at the next close).
\set ON_ERROR_STOP 1
do $$
declare v_before timestamptz;
begin
  if to_regprocedure('private.streak_run(uuid, uuid)') is null then raise exception 'COME-BACK on: 20270223016000 is not on this database'; end if;
  select starts_at into v_before from private.rule_dates where rule = 'come_back';
  raise notice 'COME-BACK on: before: %', v_before;
  if v_before < timestamptz '2999-01-01' then raise exception 'COME-BACK on: it is already on, from %; nothing changed', v_before; end if;
  update private.rule_dates set starts_at = date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos' where rule = 'come_back';
end $$;
select 'COME-BACK on from ' || to_char(starts_at at time zone 'Africa/Lagos', 'YYYY-MM-DD') || ' (Lagos)' from private.rule_dates where rule = 'come_back';
