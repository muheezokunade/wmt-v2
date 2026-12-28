-- COACH, staging only: takes away everything the coach's migration made, so the real update can run through `db push`.
-- Run by run.sh in one transaction. Every other update may have run in between: nothing here pastes back an old body.
-- The test for it: a schema dump before `apply` and after `undo` is the same (docs/runbooks/coach.md).
set local lock_timeout = '5s';

-- Once the migration has gone through `db push`, the coach belongs to it, and this must not touch it.
do $$
declare v_recorded boolean := false;
begin
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    execute $q$ select exists (select 1 from supabase_migrations.schema_migrations where name = 'coach') $q$ into v_recorded;
  end if;
  if v_recorded then raise exception 'The coach''s migration went through db push. Undo is only for the copy made by apply.' using errcode = '55000'; end if;
  if to_regclass('private.coach_settings') is null then raise exception 'The coach''s tables aren''t here: nothing to undo.' using errcode = '42P01'; end if;
end $$;

-- What was spent goes with the tables, and the real update starts from nothing again: so it's said here.
select 'Calls counted: ' || count(*) || ', millionths of a dollar: ' || coalesce(sum(coalesce(cost_micros, reserved_micros)), 0) from private.coach_calls;

-- Download my data: the three lines come out, and the rest stays as it is now.
do $$
declare
  def text := pg_get_functiondef('public.export_my_data()'::regprocedure);
  line text;
begin
  foreach line in array array[
    '      (''coach_consents'',        ''user_id = $1''),           -- COACH: what they agreed to, and when' || chr(10),
    '      (''coach_sessions'',        ''user_id = $1''),' || chr(10),
    '      (''coach_turns'',           ''user_id = $1''),' || chr(10)]
  loop
    if (length(def) - length(replace(def, line, ''))) / length(line) <> 1 then
      raise exception 'export_my_data: a line of the coach''s isn''t there exactly once';
    end if;
    def := replace(def, line, '');
  end loop;
  if def like '%coach%' then raise exception 'export_my_data still names the coach'; end if;
  execute def;
end $$;

select 'Nightly job removed: ' || cron.unschedule('wmt-coach-cleanup');
delete from private.job_runs where job = 'wmt-coach-cleanup';
delete from private.job_expectations where job = 'wmt-coach-cleanup';

drop function public.my_coach(), public.coach_agree(text, boolean), public.coach_stop(boolean), public.coach_finish(uuid, boolean),
  public.coach_turn_begin(uuid, uuid, uuid, uuid, date, text[], uuid[], text, text, bigint),
  public.coach_turn_end(uuid, uuid, jsonb, bigint, text, integer, integer, integer, integer),
  public.coach_ready(), private.coach_open_for(uuid), private.coach_full(), private.coach_shut(uuid), private.coach_nightly();
drop table public.coach_turns, public.coach_sessions, public.coach_consents, private.coach_calls, private.coach_settings;
drop table if exists private.coach_people;   -- the first copy on staging (26 Dec, 16:40) didn't have it
delete from private.rate_limit_rules where name in ('coach_minute', 'coach_day');

-- The flag, and its name in the two lists of allowed flags. The names added since stay.
delete from public.feature_flags where key = 'coach';
delete from public.platform_flags where key = 'coach';
do $$
declare v_list text;
begin
  select string_agg(quote_literal(m[1]), ', ' order by m[1]) into v_list
    from pg_catalog.pg_constraint c, regexp_matches(pg_catalog.pg_get_constraintdef(c.oid), '''([a-z0-9_]+)''', 'g') m
   where c.conname = 'platform_flags_key_check' and c.conrelid = 'public.platform_flags'::regclass and m[1] <> 'coach';
  if v_list is null then raise exception 'platform_flags_key_check was not found'; end if;
  execute 'alter table public.platform_flags drop constraint platform_flags_key_check, add constraint platform_flags_key_check check (key in (' || v_list || '))';
  execute 'alter table public.feature_flags drop constraint feature_flags_key_check, add constraint feature_flags_key_check check (key in (' || v_list || '))';
end $$;

-- Nothing left by that name.
do $$
declare v_left text;
begin
  select string_agg(what, ', ') into v_left from (
    select c.relname::text as what from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public', 'private') and c.relname like '%coach%'
    union all select p.proname::text from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private') and (p.proname like '%coach%' or p.prosrc like '%coach\_%')
    union all select jobname from cron.job where jobname like '%coach%') s;
  if v_left is not null then raise exception 'Still here: %', v_left; end if;
end $$;
notify pgrst, 'reload schema';
select 'The coach''s database is off staging.';
