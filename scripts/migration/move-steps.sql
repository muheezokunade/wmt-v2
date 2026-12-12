-- The move, one member at a time, for the members in scope_old (scope.sql), with :'cutover'.
-- Included by move.sql (production) and run-and-compare.sql (dry run), so the dry run rehearses the
-- very steps production runs. All of each step first (so a pair forms once both buddies have
-- moved), then the next step. Each call is its own statement and transaction; output is hidden.
\o /dev/null
select format('select migration.run(%L)', email) from scope_old order by email \gexec
select format('select migration.run_history(%L, %L)', email, :'cutover') from scope_old order by email \gexec
select format('select migration.run_records(%L, %L)', email, :'cutover') from scope_old order by email \gexec
\o
