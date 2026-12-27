-- FIRST-CLOSES (Reviewer, #830 27 Dec 20:26), the version to post: totals only, no member ids. Read-only.
-- On the production database it needs Muheez: he runs it, or says who may. Never on a database a builder can't drop.
--   psql "$DB" -X -v fc_released='2026-12-30 22:10+00' -f scripts/oneoff/prayers-apart-first-closes.sql
-- fc_released: when the update went live (Wednesday 30 December, 23:10 Lagos), so changes to days before the start date
-- since then are found. It prints the days closed from the start date, right and wrong, by day and by reason, and the
-- days before the start date that changed.
\set ON_ERROR_STOP on
\if :{?fc_released}
\else
  \echo 'FIRST-CLOSES: say when the update went live: -v fc_released=''2026-12-30 22:10+00'''
  \quit
\endif
\set fc_list 0
\pset footer off
\pset tuples_only on
begin read only;
\ir prayers-apart-first-closes-body.sql
rollback;
