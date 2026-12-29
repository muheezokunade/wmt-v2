-- Read-only: how the coach did in the last 24 hours, and since 31 December: messages by result, what they cost, the slowest, how
-- many had no answer, chats that saved a goal, and reports by reason. Totals only: no words, names or ids, and nothing for one
-- person. It leaves out who stopped and the distress screen on purpose: with so few people, a count could point at somebody.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem.
-- The last line is "look" or "fine". Look: in the last 24 hours, 10 messages or more with over a quarter of them unanswered, or
-- more than $1. A message whose cost isn't known counts as the most it could have cost, as in coach-spend.private.sql.
\set QUIET on
\pset footer off
begin transaction isolation level repeatable read read only;
set local statement_timeout = '30s';
\set periods '(values (1, ''last 24 hours'', now() - interval ''24 hours''), (2, ''since 31 December'', timestamptz ''2026-12-31 00:00 Africa/Lagos'')) p (n, period, since)'
-- What each result means to them. Unanswered: they saw "The coach couldn't answer that", with their words kept. Our own line: the
-- coach answered, and nothing it said could be shown. After 30 seconds without a result, a message counts as unanswered ("never settled").
\set went 'case when c.result in (''ok'', ''ok_second'') then ''answered'' when c.result is null and c.started_at > now() - interval ''30 seconds'' then ''still going'' when c.result is null or c.result in (''timeout'', ''busy'', ''failed'', ''unread'') or c.result like ''http%'' then ''unanswered'' else ''our own line'' end'

\echo '1. Messages:'
select p.period, count(c.id) as messages, count(c.id) filter (where :went = 'answered') as answered, count(c.id) filter (where :went = 'our own line') as our_own_line,
       count(c.id) filter (where :went = 'unanswered') as unanswered, round(coalesce(sum(coalesce(c.cost_micros, c.reserved_micros)), 0) / 1e6, 2) as dollars,
       count(c.id) filter (where c.cost_micros is null) as cost_not_known, round(max(c.ms) / 1000.0, 1) as slowest_seconds
  from :periods left join private.coach_calls c on c.started_at >= p.since group by p.n, p.period order by p.n;

\echo '2. The same messages, by result:'
select p.period, coalesce(c.result, case when :went = 'still going' then 'still going' else 'never settled' end) as result, :went as they_got, count(*) as messages, round(sum(coalesce(c.cost_micros, c.reserved_micros)) / 1e6, 2) as dollars, round(max(c.ms) / 1000.0, 1) as slowest_seconds
  from :periods join private.coach_calls c on c.started_at >= p.since group by p.n, p.period, 2, :went order by p.n, count(*) desc, 2;

\echo '3. Chats that saved a goal (one that was deleted since isn''t here):'
select p.period, count(s.id) as chats_that_saved_a_goal
  from :periods left join public.coach_sessions s on s.state = 'saved' and s.changed_at >= p.since group by p.n, p.period order by p.n;

\echo '4. "This answer isn''t right", by reason:'
select to_regclass('public.coach_reports') is not null as has_reports \gset
\if :has_reports
select p.period, r.reason, count(*) as reports, count(*) filter (where r.handled_at is null) as waiting
  from :periods join public.coach_reports r on r.created_at >= p.since group by p.n, p.period, r.reason order by p.n, r.reason;
\else
\echo 'Nothing there: its database update isn''t in yet.'
\echo
\endif

select case when count(*) >= 10 and count(*) filter (where :went = 'unanswered') * 4 > count(*) then 'look'
            when coalesce(sum(coalesce(c.cost_micros, c.reserved_micros)), 0) > 1000000 then 'look' else 'fine' end as verdict
  from private.coach_calls c where c.started_at >= now() - interval '24 hours' \gset
rollback;
\echo :verdict
