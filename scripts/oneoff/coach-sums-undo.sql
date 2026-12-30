-- COACH-SUMS, taken back (20270223032000): the switch, its columns and its functions. Turn it off first (coach-sums-off.sql) and
-- let a build without VITE_COACH_SUMS go live. Past goals (coach_past) and the goal history stay as they are. A second run changes nothing.
begin;
do $$
declare
  def text := pg_get_functiondef('public.my_coach()'::regprocedure);
  added text := chr(10) || '         || case when v_agreed is not null and private.coach_past_on(v_user) and exists (select 1 from public.memberships m where m.user_id = v_user and private.coach_sums_open(v_user, m.space_id))' || chr(10) ||
    '                 then jsonb_build_object(''sums'', private.coach_sums_on(v_user)) else ''{}''::jsonb end';
  v_list text;
  v_table text;
begin
  if exists (select 1 from public.platform_flags where key = 'coach_sums' and enabled) then
    raise exception 'COACH-SUMS undo: it''s still on. Run coach-sums-off.sql first';
  end if;
  if position(added in def) > 0 then execute replace(def, added, ''); end if;
  if pg_get_functiondef('public.my_coach()'::regprocedure) like '%coach_sums%' then
    raise exception 'COACH-SUMS undo: my_coach still names coach_sums; take that out by hand first';
  end if;
  delete from public.feature_flags where key = 'coach_sums';
  delete from public.platform_flags where key = 'coach_sums';
  foreach v_table in array array['platform_flags', 'feature_flags'] loop
    select string_agg(quote_literal(m[1]), ', ' order by m[1]) into v_list
      from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z0-9_]+)''', 'g') m
     where c.conname = v_table || '_key_check' and c.conrelid = format('public.%I', v_table)::regclass and m[1] <> 'coach_sums';
    execute format('alter table public.%I drop constraint %I, add constraint %I check (key in (%s))', v_table, v_table || '_key_check', v_table || '_key_check', v_list);
  end loop;
end $$;
drop function if exists public.my_coach_sums(uuid);
drop function if exists public.coach_sums_set(uuid, boolean, text);
drop function if exists private.coach_sums_open(uuid, uuid);
drop function if exists private.coach_sums_on(uuid);
alter table public.coach_consents drop constraint if exists coach_consents_sums, drop column if exists sums_version, drop column if exists sums_on_at, drop column if exists sums_off_at;
alter table private.coach_settings drop column if exists sums_version;
do $$ begin
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    delete from supabase_migrations.schema_migrations where version = '20270223032000';
  end if;
end $$;
commit;
