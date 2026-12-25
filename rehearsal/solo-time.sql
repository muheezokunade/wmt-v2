-- SOLO rehearsal: each made-up member opens Today and the family page, one after another, as the app asks the database
-- (signed in as themselves). psql -v phase=before -f rehearsal/solo-time.sql   (then phase=after)
-- Times each call of my_day, family_space and today_start (and my_buddy once SOLO is in), and keeps them in rehearsal.times.
-- Once SOLO is in, rehearsal.my_day_before (solo-keep-before.sql) is timed for the same member straight after. Local only.
\set ON_ERROR_STOP on
create table if not exists rehearsal.times (phase text, fn text, who text, n int, ms numeric);
select set_config('wmt.solo_phase', :'phase', false);
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_phase text := current_setting('wmt.solo_phase');
  v_solo boolean := exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'memberships' and column_name = 'solo_since');
  v_old boolean := v_solo and to_regprocedure('rehearsal.my_day_before(uuid)') is not null;
  r record;
  t0 timestamptz;
  ms numeric[];
begin
  for round in 1..2 loop   -- the first round warms the cache; only the second is kept
    for r in select p.n, p.id, coalesce(p.kind, 'member') as kind from rehearsal.people p where p.kind <> 'owner' order by p.n loop
      perform set_config('request.jwt.claims', json_build_object('sub', r.id, 'role', 'authenticated', 'aal', 'aal2')::text, true);
      execute 'set local role authenticated';
      t0 := clock_timestamp(); perform public.my_day(v_space);
      ms := array[extract(epoch from clock_timestamp() - t0) * 1000];
      t0 := clock_timestamp(); perform public.family_space(v_space);
      ms := ms || extract(epoch from clock_timestamp() - t0) * 1000;
      t0 := clock_timestamp(); perform public.today_start(v_space, 'wmt');
      ms := ms || extract(epoch from clock_timestamp() - t0) * 1000;
      if v_solo then
        t0 := clock_timestamp(); perform public.my_buddy(v_space);
        ms := ms || extract(epoch from clock_timestamp() - t0) * 1000;
      end if;
      if v_old then   -- the old my_day straight after the new one, for the same member
        t0 := clock_timestamp(); perform rehearsal.my_day_before(v_space);
        ms := ms || extract(epoch from clock_timestamp() - t0) * 1000;
      end if;
      execute 'reset role';
      if round = 2 then
        insert into rehearsal.times (phase, fn, who, n, ms)
        select v_phase, f, r.kind, r.n, ms[i] from unnest(array['my_day', 'family_space', 'today_start', 'my_buddy', 'my_day as before SOLO (same moment)']) with ordinality u(f, i)
         where ms[i] is not null;
      end if;
    end loop;
  end loop;
end $$;
\echo
\echo :phase — each call, in milliseconds (one call per member, after a warming round)
select fn, who, count(*) as calls, round(percentile_cont(0.5) within group (order by ms)::numeric, 2) as median_ms,
       round(percentile_cont(0.95) within group (order by ms)::numeric, 2) as p95_ms, round(max(ms), 2) as max_ms
  from rehearsal.times where phase = :'phase' group by fn, who order by fn, who;
