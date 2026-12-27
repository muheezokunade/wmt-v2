-- FIRST-CLOSES (Reviewer, #830 27 Dec 20:26), the private version: the totals and, for each wrong day, the member's id,
-- the day, what it should be and why, and what was stored. Member ids are personal: never paste this output on GitHub,
-- in a log or in a workflow; send it to Muheez only. Read-only. On the production database it needs Muheez.
--   psql "$DB" -X -v fc_released='2026-12-30 22:10+00' -f scripts/oneoff/prayers-apart-first-closes.private.sql
\set ON_ERROR_STOP on
\if :{?fc_released}
\else
  \echo 'FIRST-CLOSES: say when the update went live: -v fc_released=''2026-12-30 22:10+00'''
  \quit
\endif
\set fc_list 1
\pset footer off
\pset tuples_only on
begin read only;
\ir prayers-apart-first-closes-body.sql
rollback;
