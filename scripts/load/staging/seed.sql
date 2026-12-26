-- LOAD-STAGING (docs/launch/load-1000-staging.md, level A): 1,000 made-up members in one made-up Space, tagged with the run.
--   psql "$DB_URL" -v run=<tag> -f scripts/load/staging/seed.sql
-- STAGING or a throwaway local copy only (the workflow checks the project first). It commits, in batches of 100, so the
-- teardown (teardown.sql) can always find what it made: the Space by its slug, the people by ids made from the tag.
-- What it never makes, so nothing can be sent or charged:
--   * no email address on the people (auth.users.email null), so claim_emails skips them;
--   * no push subscription; no card, no subscription, no renewal due;
--   * every date is on the rules' day 10 March 2027 or before it, from 1 March, so the real jobs on today's real clock find
--     nothing of this Space's to close, remind or claim.
\set ON_ERROR_STOP on
\pset pager off
\if :{?run}
\else
  do $$ begin raise exception 'LOAD-STAGING: -v run=<tag> is needed'; end $$;
\endif

select :'run' ~ '^[a-z0-9]{4,24}$' as ok_tag \gset
\if :ok_tag
\else
  do $$ begin raise exception 'LOAD-STAGING: the tag is 4 to 24 lowercase letters and digits'; end $$;
\endif

-- One run at a time: no other load Space may exist.
do $$ begin
  if exists (select 1 from public.spaces where slug like 'load-%') then
    raise exception 'LOAD-STAGING: a load Space is already here; run teardown.sql for it first';
  end if;
end $$;

begin;
create temporary table load_run on commit preserve rows as
  select :'run'::text as tag, md5('load-space-' || :'run')::uuid as space_id, md5('load-plan-' || :'run')::uuid as plan_id;
insert into public.spaces (id, slug, name) select space_id, 'load-' || tag, 'Load ' || tag from load_run;
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone, lock_time, daily_standard_pct, module_community)
  select space_id, 'Africa/Lagos', false, '23:00', 80, true from load_run;
commit;

create temporary table load_people on commit preserve rows as
  select n, md5('load-person-' || (select tag from load_run) || '-' || n)::uuid as id from generate_series(1, 1000) n;

-- 10 batches of 100 people: each with a membership from 1 March, a family of 10, a goal of three daily actions,
-- and nine days of history (1 to 9 March: 70% all three, 20% one, 10% none).
do $$
declare b integer; d integer; v_space uuid := (select space_id from load_run);
begin
  for b in 0..9 loop
    insert into auth.users (id, email) select id, null from load_people where n between b * 100 + 1 and b * 100 + 100;
    update public.profiles p set first_name = 'Load ' || l.n, time_zone = 'Africa/Lagos'
      from load_people l where p.id = l.id and l.n between b * 100 + 1 and b * 100 + 100;
    insert into public.memberships (space_id, user_id, role, status, created_at)
      select v_space, id, (case when n = 1 then 'owner' else 'member' end)::public.space_role, 'active', '2027-03-01 05:00+00'
        from load_people where n between b * 100 + 1 and b * 100 + 100;
    insert into public.buddy_families (id, space_id, name)
      select md5('load-family-' || (select tag from load_run) || '-' || f)::uuid, v_space, 'Load family ' || f
        from generate_series(b * 10 + 1, b * 10 + 10) f;
    insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
      select v_space, md5('load-family-' || (select tag from load_run) || '-' || (((n - 1) / 10) + 1))::uuid, id, '2027-03-01'
        from load_people where n between b * 100 + 1 and b * 100 + 100;
    insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
      select md5('load-goal-' || (select tag from load_run) || '-' || n)::uuid, v_space, id, '2027-03-01', 'faith', 'Pray on time', 90, 'prayers'
        from load_people where n between b * 100 + 1 and b * 100 + 100;
    insert into public.tasks (space_id, owner_id, goal_id, title, effective_from)
      select v_space, l.id, md5('load-goal-' || (select tag from load_run) || '-' || l.n)::uuid, 'Action ' || a, '2027-03-01'
        from load_people l, generate_series(1, 3) a where l.n between b * 100 + 1 and b * 100 + 100;
    -- Each day's ticks on that day's own clock (18:00 Lagos), as a member sends them: no rule is switched off.
    for d in 0..8 loop
      perform set_config('wmt.test_now', (date '2027-03-01' + d)::text || ' 17:00+00', true);
      insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
        select t.space_id, t.id, t.owner_id, date '2027-03-01' + d, true, private.rules_now(), gen_random_uuid()
          from public.tasks t join load_people l on l.id = t.owner_id
         where t.space_id = v_space and l.n between b * 100 + 1 and b * 100 + 100
           and (l.n % 10 < 7 or (l.n % 10 < 9 and t.title = 'Action 1'));
    end loop;
    commit;  -- each batch on its own: a failure leaves only whole batches, which the teardown removes
    raise notice 'LOAD-STAGING: batch % of 10 seeded', b + 1;
  end loop;
end $$;

select (select count(*) from public.memberships m where m.space_id = (select space_id from load_run)) as members,
       (select count(*) from public.task_days d where d.space_id = (select space_id from load_run)) as ticks,
       pg_size_pretty(pg_database_size(current_database())) as database_size;
