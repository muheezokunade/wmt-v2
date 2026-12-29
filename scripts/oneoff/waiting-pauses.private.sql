-- WAITING-PAUSES, PRIVATE: every pause request still waiting, oldest first: who, their Space, the days asked for, everything
-- or some actions, and when it was sent (Lagos). Then "0 waiting" if there are none. Never in a public log or on the board:
-- run it where only the Reviewer reads it. The member's reason and photo are never printed.
-- Same read-only transaction and limit as waiting-pauses.sql.
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
\ir ../waiting-pauses/checks.sql
begin transaction read only;
set local statement_timeout = '30s';
select 'WAITING-PAUSES ' || to_char(now() at time zone 'Africa/Lagos', 'YYYY-MM-DD HH24:MI') || ' Lagos';
select 'waiting: ' || count(*) from pg_temp.waiting_pauses();
select coalesce(p.first_name, '?') || ' · ' || coalesce(u.email, '?') || ' · ' || coalesce(s.slug, '?')
       || ' · ' || to_char(w.start_day, 'DD Mon') || ' to ' || to_char(w.end_day, 'DD Mon') || ' (' || (w.end_day - w.start_day + 1) || ' days)'
       || ' · ' || case when w.all_actions then 'everything' else 'some actions (' || w.actions || ')' end
       || ' · sent ' || to_char(w.sent_at at time zone 'Africa/Lagos', 'DD Mon HH24:MI') || ' Lagos'
       || case when w.still_member then '' else ' · no longer an active member' end
  from pg_temp.waiting_pauses() w
  left join public.profiles p on p.id = w.user_id
  left join auth.users u on u.id = w.user_id
  left join public.spaces s on s.id = w.space_id
 order by w.sent_at, s.slug;
select '0 waiting' where not exists (select 1 from pg_temp.waiting_pauses());
commit;
