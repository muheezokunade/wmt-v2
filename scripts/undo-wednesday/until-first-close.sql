-- 28 December to 2pm Lagos on 1 January: before any day from 1 January closes. The prayers' date is set at 11:45pm on the
-- 30th with the Reviewer's own file, as planned.
begin;
select pg_temp.run('2026-12-28 00:00+00', '2026-12-30 23:00+00');
select pg_temp.at('2026-12-30 22:45+00');
\i scripts/oneoff/prayers-apart-date.sql
select pg_temp.run('2026-12-30 23:00+00', '2027-01-01 13:00+00');
commit;
