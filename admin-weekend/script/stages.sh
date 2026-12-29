#!/bin/bash
# ADMIN-WEEKEND: build the four moments as databases copied from "awk" (made-up members only, local).
set -euo pipefail
cd /tmp/mnl
PSQL="psql -h /tmp -p 55462 -U postgres -X -q -v ON_ERROR_STOP=1"
H="\\i /tmp/awk/helpers.sql
\\i /tmp/awk/run.sql"
snap() { $PSQL -d postgres -c "drop database if exists $1" -c "create database $1 template awk"; echo "snapshot $1"; }

# 1. Setup; 28 Dec to Thursday 01:05 Lagos; the date set as planned; Thursday 19:00 Lagos the evening notice; on to Friday 09:00.
$PSQL -d awk <<SQL
$H
\\i /tmp/awk/setup.sql
begin;
select pg_temp.run('2026-12-28 00:00+00', '2026-12-31 00:00+00');
select pg_temp.at('2026-12-31 00:05+00');
\\i scripts/oneoff/prayers-apart-date.sql
select pg_temp.run('2026-12-31 00:00+00', '2026-12-31 18:00+00');
commit;
begin;
select pg_temp.at('2026-12-31 18:00+00');
\\i scripts/oneoff/prayers-apart-eve.sql
select pg_temp.run('2026-12-31 18:00+00', '2027-01-01 08:00+00');
select pg_temp.at('2027-01-01 08:00+00');
commit;
SQL
snap awk_f0900
# 2. Friday 09:00 to 22:50 Lagos.
$PSQL -d awk <<SQL
$H
begin; select pg_temp.run('2027-01-01 08:00+00', '2027-01-01 22:00+00'); commit;
SQL
snap awk_f2250
# 3. To Saturday 07:00 Lagos (Friday closed at 00:05).
$PSQL -d awk <<SQL
$H
begin; select pg_temp.run('2027-01-01 22:00+00', '2027-01-02 06:00+00'); commit;
SQL
snap awk_s0700
# 4. To Saturday 09:10 Lagos: the 9:00 sweep, the 9:05 close and the 9:10 jobs.
$PSQL -d awk <<SQL
$H
begin; select pg_temp.run('2027-01-02 06:00+00', '2027-01-02 08:00+00');
select pg_temp.at('2027-01-02 08:00+00'); select private.queue_due_notifications();
select pg_temp.at('2027-01-02 08:05+00'); select pg_temp.close();
select pg_temp.at('2027-01-02 08:10+00'); select pg_temp.jobs_10(); commit;
SQL
snap awk_s0910
