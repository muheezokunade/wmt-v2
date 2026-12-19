-- GOAL-REF (#27, Reviewer 19 Dec 16:50): after a move, give moved actions their old-app daily target and put them
-- under their old-app goal. A one-off for production AFTER the move (and again after any later Move me). It needs
-- migration 20270221810000 and an export loaded with goal_ref and daily_target (export-old.sql, load-export.sql).
--
-- For every action the move made (migration.id_map, 'tasks'), in WMT:
--   1. tasks.target from the old daily_target (trimmed, at most 60 characters).
--   2. Regroup by goal: for each member, month and area, one goal per distinct goal_ref (trimmed, spaces collapsed,
--      case ignored), titled with the goal_ref as the member wrote it. A goal_ref under 3 or over 120 characters falls
--      back to the area goal ("Faith"), as do actions with none. Area goals left with no actions are removed (and
--      their id_map row, so a later move makes one again if it needs to). Each goal's target_value is its actions'
--      scheduled days in that month, as migration.run sets it.
--   3. MG-02 for every moved member must be exactly as it was before (coins, belt, XP, check-ins, streaks): days and
--      ticks don't change, only which goal an action sits under. Otherwise everything rolls back.
-- Safe to run again: goals it made are found through id_map, and it moves or fills only what still differs.
-- Counts only: no names, emails, goal titles or ids are printed.
--
-- How to run (production's SQL Editor, or psql):
--   1. Leave apply as 'no' and run the whole file. The dry run changes nothing: it ends with an error that starts
--      "DRY RUN" and gives the counts before and after.
--   2. Change apply to 'yes' and run it again. It ends with a table of counts before and after.
select set_config('goal_ref.apply', coalesce(nullif(current_setting('goal_ref.apply', true), ''), 'no'), false) as apply;

-- Every moved action in WMT with its old goal row.
create or replace function pg_temp.gr_moved()
returns table (task_id uuid, uid uuid, month date, pillar text, goal_id uuid, target text,
               goal_ref text, daily_target text, effective_from date, effective_to date, schedule text, days smallint[])
language sql
stable
as $$
  select t.id, t.owner_id, g.month, g.pillar::text, t.goal_id, t.target, og.goal_ref, og.daily_target,
         t.effective_from, t.effective_to, t.schedule::text, t.days
    from migration.id_map m
    join public.tasks t on t.id = m.new_id
    join public.goals g on g.id = t.goal_id
    join migration.old_goals og on og.id::text = split_part(m.old_id, ':', 1)
   where m.old_table = 'tasks' and t.space_id = (select id from public.spaces where slug = 'wmt')
$$;

-- A goal_ref as a key (case and spacing ignored) and as a title (as written, spaces collapsed); null when unusable.
create or replace function pg_temp.gr_title(p text) returns text language sql immutable as $$
  select case when char_length(x) between 3 and 120 then x end
    from (select btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g')) as x) s $$;

create or replace function pg_temp.gr_counts()
returns table (what text, n bigint)
language sql
stable
as $$
  with a as (select * from pg_temp.gr_moved())
  select 'moved actions', count(*) from a
  union all select 'moved actions with a daily target in the old app', count(*) from a where nullif(btrim(daily_target), '') is not null
  union all select 'moved actions with a target in v2', count(*) from a where target is not null
  union all select 'moved actions with a usable goal in the old app', count(*) from a where pg_temp.gr_title(goal_ref) is not null
  union all select 'moved actions under a goal named for their old goal', count(*) from a
             where pg_temp.gr_title(goal_ref) is not null
               and lower(pg_temp.gr_title(goal_ref)) = lower((select g.title from public.goals g where g.id = a.goal_id))
  union all select 'goals holding moved actions', count(distinct goal_id) from a
$$;

drop table if exists gr_before;
create temp table gr_before on commit preserve rows as select * from pg_temp.gr_counts();

do $gr$
declare
  v_apply boolean := current_setting('goal_ref.apply') = 'yes';
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_scope uuid[];
  v_mg_before jsonb;
  v_mg_after jsonb;
  v_counts jsonb := '{}'::jsonb;
  v_n integer;
  r record;
  v_goal uuid;
  v_area_key text;
  v_report text;
begin
  if v_space is null then raise exception 'WMT not found'; end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'tasks' and column_name = 'target') then
    raise exception 'migration 20270221810000 (tasks.target) is not applied yet';
  end if;
  if not exists (select 1 from migration.old_goals where goal_ref is not null or daily_target is not null) then
    raise exception 'the loaded export has no goal_ref or daily_target: load a fresh export (export-old.sql, load-export.sql) first';
  end if;

  -- MG-02 before, for every moved member.
  select array_agg(old_id::uuid) into v_scope from migration.id_map where old_table = 'users';
  select jsonb_object_agg(check_name, jsonb_build_array(old_app, v2, ok)) into v_mg_before
    from migration.compare_totals(v_scope) where gated;

  drop table if exists gr_a;
  create temp table gr_a on commit drop as select * from pg_temp.gr_moved();

  -- 1. Daily targets.
  update public.tasks t set target = left(btrim(regexp_replace(a.daily_target, '\s+', ' ', 'g')), 60)
    from gr_a a
   where t.id = a.task_id and nullif(btrim(a.daily_target), '') is not null
     and t.target is distinct from left(btrim(regexp_replace(a.daily_target, '\s+', ' ', 'g')), 60);
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('targets_set', v_n);
  select count(*) into v_n from gr_a where char_length(btrim(regexp_replace(coalesce(daily_target, ''), '\s+', ' ', 'g'))) > 60;
  v_counts := v_counts || jsonb_build_object('targets_cut_to_60', v_n);

  -- 2. One goal per member, month, area and goal_ref.
  v_n := 0;
  for r in
    -- The title: the spelling her actions use most; on a tie, the one that sorts first byte by byte, which puts a
    -- capitalised spelling ("Consistent Quran") ahead of a lower-case one.
    with keyed as (
      select a.uid, a.month, a.pillar, a.task_id, pg_temp.gr_title(a.goal_ref) as t, lower(pg_temp.gr_title(a.goal_ref)) as k
        from gr_a a where pg_temp.gr_title(a.goal_ref) is not null),
    spelt as (
      select uid, month, pillar, k, t, count(*) as n from keyed group by uid, month, pillar, k, t)
    select g.uid, g.month, g.pillar, g.k,
           (select s2.t from spelt s2 where s2.uid = g.uid and s2.month = g.month and s2.pillar = g.pillar and s2.k = g.k
             order by s2.n desc, s2.t collate "C" limit 1) as title,
           g.tasks
      from (select uid, month, pillar, k, array_agg(task_id) as tasks from keyed group by uid, month, pillar, k) g
     order by g.uid, g.month, g.pillar, g.k
  loop
    v_goal := migration.new_id('goals', r.uid || ':' || r.month || ':' || r.pillar || ':ref:' || md5(r.k));
    if v_goal is not null and not exists (select 1 from public.goals where id = v_goal) then
      delete from migration.id_map where old_table = 'goals' and new_id = v_goal;
      v_goal := null;
    end if;
    if v_goal is null then
      insert into public.goals (space_id, owner_id, month, pillar, title, target_value, target_unit, position)
      values (v_space, r.uid, r.month, r.pillar::public.pillar, r.title, 1, 'actions',
              (select coalesce(max(position) + 1, 0) from public.goals where owner_id = r.uid and month = r.month and space_id = v_space))
      returning id into v_goal;
      perform migration.remember('goals', r.uid || ':' || r.month || ':' || r.pillar || ':ref:' || md5(r.k), v_goal);
      v_n := v_n + 1;
    end if;
    update public.tasks set goal_id = v_goal where id = any (r.tasks) and goal_id <> v_goal;
  end loop;
  v_counts := v_counts || jsonb_build_object('goals_made', v_n);
  select count(*) into v_n from gr_a a join public.tasks t on t.id = a.task_id where t.goal_id <> a.goal_id;
  v_counts := v_counts || jsonb_build_object('actions_moved_to_their_goal', v_n);

  -- Actions with no usable goal_ref go back under their area goal (only matters on a re-run after an edit).
  for r in select a.task_id, a.uid, a.month, a.pillar from gr_a a where pg_temp.gr_title(a.goal_ref) is null loop
    v_goal := migration.new_id('goals', r.uid || ':' || r.month || ':' || r.pillar);
    if v_goal is null or not exists (select 1 from public.goals where id = v_goal) then
      insert into public.goals (space_id, owner_id, month, pillar, title, target_value, target_unit, position)
      values (v_space, r.uid, r.month, r.pillar::public.pillar, initcap(r.pillar), 1, 'actions',
              (select coalesce(max(position) + 1, 0) from public.goals where owner_id = r.uid and month = r.month and space_id = v_space))
      returning id into v_goal;
      delete from migration.id_map where old_table = 'goals' and old_id = r.uid || ':' || r.month || ':' || r.pillar;
      perform migration.remember('goals', r.uid || ':' || r.month || ':' || r.pillar, v_goal);
    end if;
    update public.tasks set goal_id = v_goal where id = r.task_id and goal_id <> v_goal;
  end loop;

  -- Area goals the move made that now hold no actions: removed, with their id_map row.
  with gone as (
    delete from public.goals g
     using migration.id_map m
     where m.old_table = 'goals' and m.new_id = g.id and g.space_id = v_space
       and m.old_id ~ '^[0-9a-f-]{36}:[0-9-]{10}:[a-z]+$'
       and not exists (select 1 from public.tasks t where t.goal_id = g.id)
    returning g.id)
  delete from migration.id_map m using gone where m.old_table = 'goals' and m.new_id = gone.id;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('empty_area_goals_removed', v_n);

  -- target_value: the scheduled days of each goal's actions in its month (as migration.run counts them).
  update public.goals g
     set target_value = greatest(1, least(100000, coalesce((
           select count(*) from public.tasks t
            cross join generate_series(greatest(t.effective_from, g.month),
                                       least(coalesce(t.effective_to, (g.month + interval '1 month - 1 day')::date),
                                             (g.month + interval '1 month - 1 day')::date), interval '1 day') d
            where t.goal_id = g.id
              and (t.schedule <> 'days' or extract(dow from d)::smallint = any (t.days))), 0)))
   where g.id in (select t.goal_id from public.tasks t join gr_a a on a.task_id = t.id)
     and g.target_unit = 'actions';
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('goal_targets_recounted', v_n);

  -- 3. MG-02 exactly as before.
  select jsonb_object_agg(check_name, jsonb_build_array(old_app, v2, ok)) into v_mg_after
    from migration.compare_totals(v_scope) where gated;
  if v_mg_after is distinct from v_mg_before then
    raise exception 'MG-02 changed, so nothing was kept. Before: %. After: %', v_mg_before, v_mg_after;
  end if;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space, null, 'migration.goal_ref', 'goals', null, v_counts || jsonb_build_object('apply', v_apply));

  if not v_apply then
    select string_agg(format('%s: %s -> %s', coalesce(b.what, a.what), coalesce(b.n::text, '-'), coalesce(a.n::text, '-')), E'\n'
                      order by coalesce(b.what, a.what))
      into v_report
      from gr_before b full join pg_temp.gr_counts() a on a.what = b.what;
    raise exception E'DRY RUN, nothing changed (MG-02 unchanged). Steps: %\nBefore -> after:\n%', v_counts, v_report;
  end if;
end
$gr$;

-- Before and after.
select coalesce(b.what, a.what) as what, b.n as before, a.n as after
  from gr_before b
  full join pg_temp.gr_counts() a on a.what = b.what
order by 1;
