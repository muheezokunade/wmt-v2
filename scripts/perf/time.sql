-- SLOW-LIST: times every public function a signed-in person may call, as a member and as the admin, and every
-- scheduled job, three times each, each call rolled back. Run after seed.sql: psql -v label=main-1000 -f time.sql
-- Writes perf.results; report.sql reads them. Arguments are made up from each argument's name and type (the
-- member's own family, goal and action, today, this month); a call those can't satisfy is listed with its error.
\set ON_ERROR_STOP on
\set QUIET on
drop schema if exists perf cascade;
create schema perf;
create table perf.ids as
select (select id from public.spaces where slug = 'wmt') as space,
       '5f100000-0000-4000-8000-000000000002'::uuid as member,
       '5f100000-0000-4000-8000-000000000001'::uuid as other,
       '5f000000-0000-4000-8000-0000000000a1'::uuid as admin,
       (select family_id from public.buddy_family_members where user_id = '5f100000-0000-4000-8000-000000000002') as family,
       (select id from public.goals where owner_id = '5f100000-0000-4000-8000-000000000002' and month = '2027-01-01' order by title limit 1) as goal,
       (select id from public.tasks where owner_id = '5f100000-0000-4000-8000-000000000002' and builtin is null
          and effective_from between '2027-01-01' and '2027-01-20' order by title limit 1) as task,
       (select id from public.tasks where owner_id = '5f100000-0000-4000-8000-000000000002' and builtin is null
          and effective_from between '2027-01-01' and '2027-01-20' order by title offset 5 limit 1) as task_undone,
       (select family_id from public.buddy_family_members where user_id = '5f100000-0000-4000-8000-000000000001') as other_family,
       '5f400000-0000-4000-8000-000000000001'::uuid as newcomer,
       '5f100000-0000-4000-8000-000000000010'::uuid as misser;

-- One argument's made-up value, as SQL, from its name and type.
create function perf.arg(p_name text, p_type oid) returns text language sql stable as $$
  with n as (select lower(regexp_replace(coalesce(p_name, ''), '^(p_|_)', '')) as k), i as (select * from perf.ids)
  select case
    when p_type = 'uuid'::regtype then
      case when k ~ 'space' then quote_literal(i.space) || '::uuid'
           when k ~ 'famil' then quote_literal(i.family) || '::uuid'
           when k ~ 'goal' then quote_literal(i.goal) || '::uuid'
           when k ~ '(task|action)' then quote_literal(i.task) || '::uuid'
           when k ~ '(member|user|person|buddy|target|who|owner|account|people|^of$|^for$)' then quote_literal(i.other) || '::uuid'
           else 'null::uuid' end
    when p_type = 'date'::regtype then case when k ~ 'month' then '''2027-01-01''::date' when k ~ 'week' then '''2027-01-18''::date' else '''2027-01-20''::date' end
    when p_type in ('timestamptz'::regtype, 'timestamp'::regtype) then '''2027-01-20 21:00+01''::timestamptz'
    when p_type = 'time'::regtype then '''20:00''::time'
    when p_type = 'text'::regtype then
      case when k ~ 'season' then '''2027''' when k ~ 'email' then '''perf-5@example.test''' when k ~ '(zone|tz)' then '''Africa/Lagos'''
           when k ~ 'month' then '''2027-01''' when k ~ '(whatsapp|phone)' then '''+2348000000005''' else '''x''' end
    when p_type in ('int2'::regtype, 'int4'::regtype, 'int8'::regtype, 'numeric'::regtype) then '1'
    when p_type = 'bool'::regtype then 'false'
    when p_type in ('jsonb'::regtype, 'json'::regtype) then '''{}''::' || format_type(p_type, null)
    when p_type in ('text[]'::regtype, 'uuid[]'::regtype, 'date[]'::regtype, 'int4[]'::regtype) then '''{}''::' || format_type(p_type, null)
    when exists (select 1 from pg_enum e where e.enumtypid = p_type) then
      quote_literal((select enumlabel from pg_enum e where e.enumtypid = p_type order by enumsortorder limit 1)) || '::' || format_type(p_type, null)
    else 'null::' || format_type(p_type, null) end
  from n, i
$$;

create table perf.calls (id serial primary key, name text, who text, sql text);
-- Every public function a signed-in person may run, with only the arguments that have no default.
insert into perf.calls (name, who, sql)
select p.oid::regprocedure::text, w.who,
       case when p.proretset then 'select count(*) from ' else 'select ' end || 'public.' || quote_ident(p.proname) || '(' ||
       coalesce((select string_agg(case when p.proargnames[k] is not null and p.proargnames[k] <> ''
                                         then quote_ident(p.proargnames[k]) || ' => ' else '' end || perf.arg(p.proargnames[k], p.proargtypes[k - 1]), ', ' order by k)
                 from generate_series(1, p.pronargs - p.pronargdefaults) k), '') || ')'
from pg_proc p join pg_namespace s on s.oid = p.pronamespace
cross join (values ('member'), ('admin')) w(who)
where s.nspname = 'public' and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype
  and has_function_privilege('authenticated', p.oid, 'execute')
  and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
order by 1, 2;
-- Every scheduled job, as the scheduler runs it.
insert into perf.calls (name, who, sql) select 'job: ' || jobname || ' (' || schedule || ')', 'job', command from cron.job order by jobname;

-- Real arguments for the calls that matter most (ticking, goals, the admin's lists), where made-up ones stop at a check.
\ir overrides.sql

create table perf.results (call_id int, run int, ms numeric, err text);
create function perf.run(p_call int, p_run int) returns void language plpgsql as $$
declare c perf.calls; t0 timestamptz; v_ms numeric; v_err text;
begin
  select * into c from perf.calls where id = p_call;
  -- Members call at 21:00 Lagos; the jobs run just after the 23:00 lock, when the close has the day to do.
  perform set_config('wmt.test_now', case when c.who = 'job' then '2027-01-20 23:05+01' else '2027-01-20 21:00+01' end, true);
  begin
    if c.who <> 'job' then
      perform set_config('request.jwt.claims', json_build_object('sub', case c.who when 'admin' then (select admin from perf.ids) else (select member from perf.ids) end,
        'role', 'authenticated', 'aal', 'aal2')::text, true);
      execute 'set local role authenticated';
    end if;
    t0 := clock_timestamp();
    execute c.sql;
    v_ms := extract(epoch from clock_timestamp() - t0) * 1000;
    raise exception using errcode = 'PRFRB', message = 'perf rollback';
  exception
    when query_canceled then v_ms := extract(epoch from clock_timestamp() - t0) * 1000; v_err := 'timeout';
    when others then
      if sqlstate <> 'PRFRB' then v_ms := extract(epoch from clock_timestamp() - t0) * 1000; v_err := sqlstate || ' ' || left(sqlerrm, 160); end if;
  end;
  insert into perf.results values (p_call, p_run, round(v_ms, 2), v_err);
end;
$$;
\set ON_ERROR_STOP off
set statement_timeout = '120s';
select format('select perf.run(%s, %s)', id, r) from perf.calls, generate_series(1, 3) r order by id, r \gexec
reset statement_timeout;
