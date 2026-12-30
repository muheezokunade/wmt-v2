-- GOAL-SIM 3: where a goal was heading when the member first looked this month, so the month review can say what changed.
-- The member's own app works the numbers out and sends them when it opens the simulator or the month review. The first one
-- stays: nothing is ever filled in afterwards, and a goal without one says "We'll compare from next month".
--   * A goal belongs to one month, so there's one row for each goal. One carried into the next month is a new goal with its own
--     row (goals.kept_from points back), and months aren't compared with each other yet.
--   * Only the member reads it. It's in Download my data, and goes with the goal or the account.
--   * It holds no count of days that were due: that would show whether days were excused. How often they keep a goal is for
--     their own screen only: beside ticks somebody else can see, it would say the same thing.
--   * Kept 13 months.
create table public.goal_snapshots (
  goal_id     uuid primary key references public.goals (id) on delete cascade,
  space_id    uuid not null references public.spaces (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  month       date not null check (extract(day from month) = 1),
  taken_on    date not null,
  -- The rest is the engine's Projection (src/lib/simulator/projection.ts), without titles.
  -- The last day it looks to.
  until       date not null,
  -- What they had logged from recorded_from to taken_on, and what the days after it add by `until`.
  recorded    numeric(16, 2) not null check (recorded >= 0),
  recorded_from date not null,
  projected   numeric(16, 2) not null check (projected >= 0),
  activity    text not null check (activity in ('general', 'quran-reading', 'quran-memorising', 'quran-revising', 'quran-listening', 'quran-understanding')),
  unit        text not null check (char_length(unit) between 1 and 40),
  -- 'own' from their record, 'plan' before there's enough of it; and how much of it is kept, 0 to 1.
  basis       text not null check (basis in ('own', 'plan')),
  rate        numeric(3, 2) not null check (rate between 0 and 1),
  -- How much is planned in a week, and each time (null when the goal's actions differ).
  per_week    numeric(16, 2) not null check (per_week >= 0),
  each_time   numeric(16, 2) check (each_time > 0),
  -- The actions it counted, by the id they keep when one is changed (tasks.series_id).
  series      uuid[] not null default '{}' check (cardinality(series) <= 50),
  engine      smallint not null check (engine between 1 and 999),
  created_at  timestamptz not null default now(),
  check (date_trunc('month', taken_on)::date = month),
  check (recorded_from <= taken_on),
  check (until > taken_on and until <= taken_on + 731)
);
create index goal_snapshots_user_idx on public.goal_snapshots (user_id, month);
create index goal_snapshots_month_idx on public.goal_snapshots (month);
create index goal_snapshots_space_idx on public.goal_snapshots (space_id);
alter table public.goal_snapshots enable row level security;
revoke all on public.goal_snapshots from public, anon, authenticated;
grant select on public.goal_snapshots to authenticated;
create policy goal_snapshots_select on public.goal_snapshots for select to authenticated
  using (user_id = (select private.current_user_id()));

-- Keeps the ones that aren't there yet, and answers how many. A goal that isn't theirs, isn't this month's or was dropped is
-- left out without a word; a number that makes no sense refuses the lot.
-- p_rows: [{"goal": uuid, "until": date, "recorded": n, "from": date, "projected": n, "activity": text, "basis": "own"|"plan", "rate": 0-1,
--           "per_week": n, "each": n or null, "series": [uuid], "engine": n}]
create function public.keep_goal_snapshots(p_space uuid, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_today date;
  v_kept integer;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 50 then
    raise exception 'bad_rows' using errcode = '22023';
  end if;
  v_today := private.member_date(p_space, v_user);
  insert into public.goal_snapshots (goal_id, space_id, user_id, month, taken_on, until, recorded, recorded_from, projected, activity, unit, basis, rate, per_week, each_time, series, engine)
  select g.id, p_space, v_user, g.month, v_today, r.until, r.recorded, r."from", r.projected, r.activity, btrim(g.target_unit), r.basis, r.rate, r.per_week, r."each",
         coalesce(r.series, '{}'), r.engine
    from jsonb_to_recordset(p_rows) as r(goal uuid, until date, recorded numeric, "from" date, projected numeric, activity text, basis text, rate numeric,
                                         per_week numeric, "each" numeric, series uuid[], engine smallint)
    join public.goals g on g.id = r.goal
   where g.space_id = p_space and g.owner_id = v_user and g.month = date_trunc('month', v_today)::date
     and (g.dropped_from is null or g.dropped_from > v_today)
  on conflict (goal_id) do nothing;
  get diagnostics v_kept = row_count;
  return v_kept;
end;
$$;
revoke execute on function public.keep_goal_snapshots(uuid, jsonb) from public, anon, service_role;
grant execute on function public.keep_goal_snapshots(uuid, jsonb) to authenticated;

-- 13 months: last January is still there to look back on in January.
create function private.goal_snapshots_nightly()
returns void
language plpgsql
security definer
set search_path = ''
set lock_timeout = '3s'
as $$
declare
  v_started timestamptz := clock_timestamp();
  v_gone bigint;
begin
  delete from public.goal_snapshots
   where goal_id in (select s.goal_id from public.goal_snapshots s
                      where s.month < (date_trunc('month', now()) - interval '13 months')::date limit 20000);
  get diagnostics v_gone = row_count;
  perform public.record_job_run('wmt-goal-snapshots', v_started, true, null, v_gone);
exception when others then
  perform public.record_job_run('wmt-goal-snapshots', v_started, false, sqlstate, null);
end;
$$;
revoke execute on function private.goal_snapshots_nightly() from public, anon, authenticated, service_role;
insert into private.job_expectations (job, max_age, calendar_hour, calendar_iso_days)
values ('wmt-goal-snapshots', interval '1 hour', '03:55', array[1,2,3,4,5,6,7]::smallint[]);
select cron.schedule('wmt-goal-snapshots', '55 3 * * *', 'select private.goal_snapshots_nightly();');

-- Download my data. Patched, so it keeps whatever other updates put there; the line it finds stays as it was.
do $$
declare
  def text := pg_get_functiondef('public.export_my_data()'::regprocedure);
  old text := '      (''month_reviews'',         ''user_id = $1''),';
begin
  if (length(def) - length(replace(def, old, ''))) / length(old) <> 1 then
    raise exception 'GOAL-SIM 3: export_my_data has changed; update this migration';
  end if;
  execute replace(def, old, old || chr(10) || '      (''goal_snapshots'',        ''user_id = $1''),           -- GOAL-SIM 3');
end $$;
