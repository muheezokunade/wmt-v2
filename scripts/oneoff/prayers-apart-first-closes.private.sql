-- FIRST-CLOSES (Reviewer, #830 27 Dec 20:26 and 21:28), the private version: the totals and, for each wrong day, the
-- member's id, the day, the stored status and the right one. Go-live encrypts a .private.sql's whole output to the
-- Reviewer; never paste it anywhere. Read-only; otherwise the same as prayers-apart-first-closes.sql.
\set ON_ERROR_STOP on
\pset footer off
\pset tuples_only on
-- When the update went live (Thursday 31 December, about 00:30 Lagos; set fc_released to the real time if it differs): days before the start date changed after this are
-- counted. Go-live passes no -v, so this is the default; -v fc_released='…' overrides it. Empty stops with an error.
\if :{?fc_released}
\else
  \set fc_released '2026-12-30 23:30+00'
\endif
select :'fc_released' <> '' as fc_released_given,
       to_regclass('private.day_prayers') is not null and to_regproc('private.is_first_prayer_day') is not null
         and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'space_settings'
                       and column_name = 'prayers_apart_from') as fc_in \gset
\if :fc_released_given
\else
  \echo 'FIRST-CLOSES: fc_released is empty. Say when the update went live, or leave it out for 2026-12-30 23:30+00. Nothing was checked.'
  do $$ begin raise exception 'FIRST-CLOSES: fc_released is empty'; end $$;
\endif
\if :fc_in
\else
  \echo 'FIRST-CLOSES: not in yet. PRAYERS-APART (20270222997500) is not on this database. Nothing was checked.'
  do $$ begin raise exception 'FIRST-CLOSES: not in yet'; end $$;
\endif
\set fc_list 1
-- Not `begin read only`: Postgres refuses to fill even a temp table there. The body only reads, and it's all rolled back.
begin;
set local statement_timeout = '50s';
\ir prayers-apart-first-closes-body.sql
rollback;
