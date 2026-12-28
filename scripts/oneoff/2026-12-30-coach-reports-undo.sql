-- COACH-REPORT undo (20270222997000), by itself. Staging first; on production only with Muheez.
-- ORDER, newest first: undo #987 (20270222997500 and 997550, scripts/oneoff/2027-01-prayers-apart-undo.sql) BEFORE this one. It
-- stops if #987 is still in. Undo Monday's updates (docs/runbooks/undo-monday.sql) after this one.
-- What it does, in one transaction:
--   * Six functions go back to the bodies they had just before 997000: my_coach, coach_stop, coach_turn_end, export_my_data,
--     private.coach_nightly and private.admin_waiting. Each change is turned round in the body that's there now. If that body
--     isn't what we expect, it stops and changes nothing.
--   * The six new functions go, with the switch `coach_report` and its limit of 10 a day.
-- WHAT STAYS: public.coach_reports, with every report. While it's undone:
--   * A member still reaches only their own rows. The owner's page can't show any, so read what's waiting BEFORE you run this.
--   * NOTHING DELETES THEM: not the 30 days, and not Stop. The Privacy page promises both. An account that's deleted still takes
--     its reports with it. If this stays undone for more than a few days, the ones past their time have to go by hand.
--   * Download my data leaves them out.
-- The app needs nothing: the button goes by itself, because my_coach() no longer offers it.
-- TO PUT IT BACK: take the line 20270222997000 out of supabase_migrations.schema_migrations, then apply the update again. It finds
-- the table there, keeps the reports, and deletes only those of people who stopped the coach in between. Then coach-report-on.sql.
-- Prints counts only. A second run stops at the first check.
begin;

do $$
begin
  if to_regprocedure('public.coach_report_save(uuid, uuid, uuid, text, text, text, text)') is null then
    raise exception 'COACH-REPORT undo: 20270222997000 is not here, so there is nothing to undo';
  end if;
  if to_regclass('private.day_prayers') is not null or to_regprocedure('private.prayers_apart_on(uuid, date)') is not null then
    raise exception 'COACH-REPORT undo: undo 20270222997500 (prayers apart) first';
  end if;
end $$;

create function pg_temp.unpatch(p_function regprocedure, p_new text, p_old text) returns void language plpgsql as $undo$
declare def text := pg_get_functiondef(p_function);
begin
  if (length(def) - length(replace(def, p_new, ''))) / length(p_new) <> 1 then
    raise exception 'COACH-REPORT undo: % is not what we expect; nothing was changed', p_function;
  end if;
  execute replace(def, p_new, p_old);
end;
$undo$;

do $six$
begin
  perform pg_temp.unpatch('public.my_coach()',
    'return case when private.coach_open_for(v_user) and exists (select 1 from public.memberships m where m.user_id = v_user and m.status = ''active'' and public.feature_enabled(''coach_report'', m.space_id))' || chr(10) ||
    '              then ''{"report":true}''::jsonb else ''{}''::jsonb end ||' || chr(10) || '         jsonb_build_object(''open'',',
    'return jsonb_build_object(''open'',');

  perform pg_temp.unpatch('public.coach_stop(boolean)',
    'delete from public.coach_reports where user_id = v_user;' || chr(10) || '  delete from public.coach_sessions where user_id = v_user;',
    'delete from public.coach_sessions where user_id = v_user;');

  perform pg_temp.unpatch('public.coach_turn_end(uuid, uuid, jsonb, bigint, text, integer, integer, integer, integer)',
    'delete from public.coach_reports where user_id = v_turn.user_id;' || chr(10) || '    delete from public.coach_sessions where user_id = v_turn.user_id;',
    'delete from public.coach_sessions where user_id = v_turn.user_id;');

  perform pg_temp.unpatch('private.coach_nightly()',
    'delete from private.coach_calls where started_at < now() - interval ''13 months'';' || chr(10) || '  delete from public.coach_reports where created_at < now() - interval ''30 days'';',
    'delete from private.coach_calls where started_at < now() - interval ''13 months'';');

  perform pg_temp.unpatch('public.export_my_data()',
    '      (''coach_turns'',           ''user_id = $1''),' || chr(10) || '      (''coach_reports'',         ''user_id = $1''),           -- COACH-REPORT',
    '      (''coach_turns'',           ''user_id = $1''),');

  perform pg_temp.unpatch('private.admin_waiting(uuid, uuid)',
    'where r.space_id = p_space and r.handled_at is null)' || chr(10) ||
    '              + case when (select owner from who) and public.feature_enabled(''coach_report'', p_space)' || chr(10) ||
    '                     then (select count(*) from public.coach_reports c where c.space_id = p_space and c.handled_at is null) else 0 end,',
    'where r.space_id = p_space and r.handled_at is null),');
end $six$;
drop function pg_temp.unpatch(regprocedure, text, text);

drop function public.coach_reports_for_owner(uuid);
drop function public.coach_report_handled(uuid, boolean);
drop function public.coach_report_save(uuid, uuid, uuid, text, text, text, text);
drop function public.coach_report_answer(uuid, uuid, uuid);
drop function private.coach_report_reply(uuid, uuid, uuid);
drop function private.coach_report_owner(uuid);

-- The switch: off, with a line in the audit log if it was on, then gone from both lists, as before the update.
do $$
declare v_keys text[]; v_list text;
begin
  insert into public.audit_log (space_id, actor_id, action, target_table, details)
  select (select id from public.spaces where slug = 'wmt'), null, 'platform_flag.set', 'platform_flags',
         jsonb_build_object('key', 'coach_report', 'from', true, 'to', false, 'by', 'one-off undo')
    from public.platform_flags where key = 'coach_report' and enabled;
  delete from public.feature_flags where key = 'coach_report';
  delete from public.platform_flags where key = 'coach_report';
  select array_agg(m[1]) into v_keys
    from pg_catalog.pg_constraint c, regexp_matches(pg_catalog.pg_get_constraintdef(c.oid), '''([a-z0-9_]+)''', 'g') m
   where c.conname = 'platform_flags_key_check' and c.conrelid = 'public.platform_flags'::regclass and m[1] <> 'coach_report';
  if v_keys is null then raise exception 'COACH-REPORT undo: platform_flags_key_check was not found'; end if;
  select string_agg(quote_literal(k), ', ' order by k) into v_list from unnest(v_keys) k;
  execute 'alter table public.platform_flags drop constraint platform_flags_key_check, add constraint platform_flags_key_check check (key in (' || v_list || '))';
  execute 'alter table public.feature_flags drop constraint feature_flags_key_check, add constraint feature_flags_key_check check (key in (' || v_list || '))';
end $$;
delete from private.rate_limit_rules where name = 'coach_report';

-- Nothing may still point at what has gone. Postgres doesn't look inside function bodies when a function is dropped, so we do.
do $$
declare v_left text;
begin
  select string_agg(p.oid::regprocedure::text, ', ') into v_left
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private') and p.prosrc ~ 'coach_report';
  if v_left is not null then raise exception 'COACH-REPORT undo: these still point at the reports: %; nothing was changed', v_left; end if;
end $$;
commit;

select (select count(*) from public.coach_reports) as reports_kept,
       (select count(*) from public.coach_reports where handled_at is null) as reports_not_handled,
       (select count(*) from public.coach_reports where created_at < now() - interval '30 days') as reports_past_30_days,
       to_regprocedure('public.coach_reports_for_owner(uuid)') is null as functions_gone,
       not exists (select 1 from public.platform_flags where key = 'coach_report') as switch_gone;
