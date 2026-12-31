-- COACH, staging only: opens the coach for one walk. Only .github/workflows/coach-walk-staging.yml runs it (through run.sh, in one
-- transaction), and closes it again afterwards whatever happens. It adds nobody to the list: the walk adds its own made-up
-- members and deletes them.
-- Staging's part of the testing pot is $8. Its made-up conversations come out of it too, and this database doesn't count those. So
-- walks get $2 of it, for all of them together. private.coach_calls keeps the count, so nothing here or in close.sql deletes from it.
\set pot 2000000
set local lock_timeout = '5s';

-- What's wrong is said with \echo: private-log.sh keeps the words of a database error out of the public log.
do $$
declare v_recorded boolean := false;
begin
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    execute $q$ select exists (select 1 from supabase_migrations.schema_migrations where name = 'coach') $q$ into v_recorded;
  end if;
  perform set_config('wmt.coach_real', (v_recorded and to_regclass('private.coach_settings') is not null)::text, true);
end $$;
select current_setting('wmt.coach_real') as real \gset
\if :real
\else
  \echo 'Not opened: the coach''s real update isn''t on staging.'
  do $$ begin raise exception 'The coach''s real update isn''t here' using errcode = '55000'; end $$;
\endif

-- A call whose cost isn't known counts as the most it could have cost. A walk needs a few cents, and up to 38 set aside at a time.
select coalesce(sum(coalesce(cost_micros, reserved_micros)), 0) as used, 'Spent on staging so far: $' || to_char(coalesce(sum(coalesce(cost_micros, reserved_micros)), 0) / 1e6, 'FM990.00')
       || ' of $' || to_char(:pot / 1e6, 'FM990.00') || ', in ' || count(*) || ' calls.' as spent,
       coalesce(sum(coalesce(cost_micros, reserved_micros)), 0) > :pot - 500000 as empty from private.coach_calls \gset
\echo :spent
\if :empty
  \echo 'Not opened: less than 50 cents of the walks'' part is left.'
  do $$ begin raise exception 'The testing pot is empty' using errcode = '55000'; end $$;
\endif

update private.coach_settings set calls_on = true, budget_micros = :pot, budget_period = 'ever';
-- "This answer isn't right" (coach_report) with it, so the walk tries that too. It's not there before its own update.
update public.platform_flags set enabled = true, updated_at = now() where key in ('coach', 'coach_report') and not enabled;
select coalesce(public.feature_enabled('coach', (select id from public.spaces where slug = 'wmt')), false) as flag_on \gset
\if :flag_on
\else
  \echo 'Not opened: the flag is still off for WMT. Its own switch (feature_flags) says off, or the flag or the Space is missing.'
  do $$ begin raise exception 'The coach''s flag is still off' using errcode = '55000'; end $$;
\endif
select 'The coach is open on staging, for this walk. On the list: ' || count(*) || '.' from private.coach_people;
