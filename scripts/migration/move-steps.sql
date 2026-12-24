-- The move, one member at a time, for the members in scope_old (scope.sql), with :'cutover'.
-- Included by move.sql (production) and run-and-compare.sql (dry run), so the dry run rehearses the
-- very steps production runs. All of each step first (so a pair forms once both buddies have
-- moved), then the next step. Each call is its own statement and transaction; output is hidden.
\o /dev/null
select format('select migration.run(%L)', email) from scope_old order by email \gexec
\o
\ir own-v2-days.sql
\o /dev/null
select format('select migration.run_history(%L, %L)', email, :'cutover') from scope_old order by email \gexec
select format('select migration.run_records(%L, %L)', email, :'cutover') from scope_old order by email \gexec
\o
-- DAY-30 (a) (Muheez's yes, 22 Dec): in the run that moves everyone on the night of 29 Dec (moved_before given, cutover
-- 30 Dec), 30 Dec is a leave day WMT gives, since they first hear about v2 that morning. It uses none of their own
-- leave. Only that run: never the beta families (not in scope_old) and not the 1 Jan run (another cutover).
select :'moved_before' <> '' and :'cutover' = '2026-12-30' as give_move_leave \gset
\if :give_move_leave
  select coalesce(sum(migration.give_move_leave(email, :'cutover')), 0) as move_leave_given from scope_old \gset
  \echo 'Leave day given on the cutover day (count):' :move_leave_given
\endif
