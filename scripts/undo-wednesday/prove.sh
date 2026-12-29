#!/bin/bash
# UNDO-WEDNESDAY's proof (Reviewer, #830 28 Dec 16:16): Wednesday's database with made-up life in it, then
# docs/runbooks/undo-wednesday.sql each way, then the app as it was. Runs only by hand, on a local Postgres, never on
# staging or production (it makes and drops databases). Made-up people only.
#
#   MAIN_DB=<a database with every migration of main before Wednesday> scripts/undo-wednesday/prove.sh
#
# Run it from a checkout of Wednesday's release (the join), so that supabase/migrations has the six updates and
# scripts/oneoff has their undo files and prayers-apart-date.sql. Connection: the usual PGHOST, PGPORT and PGUSER (a
# superuser: it creates databases from templates).
#
# The made-up group (setup.sql) lives in the group the migrations make (slug "wmt"), from 28 December, hour by hour, with
# the jobs and the close as they run live (run.sql). The prayers' date is set at 11:45pm on the 30th. Then:
#   ca  undo everything at 2pm on Friday 1 January, before any day from the 1st has closed
#   cb  undo everything at midnight on Friday, after the 1st has closed for everyone; days closed again by hand
#   cd  undo everything at midnight on Saturday 2 January, after Friday's notes fell due; days closed again by hand
#   cs  undo only the Solah rule at 2pm on Friday
# For each: what every member has, owes and has ticked just before the undo and just after it (check.sql: lines that
# differ), the page run a second time (every step skipped), Today opening for everyone and Welcome finished (app.sql),
# then 1 to 4 January on the app as it was, with a pause, a late payment and ticks every day (after.sql, report.sql).
# Last, every object that differs from what each way should give back (objects.sql).
set -e
cd "$(dirname "$0")/../.."
: "${MAIN_DB:?set MAIN_DB to a database with every migration of main before Wednesday}"
P="psql -X -v ON_ERROR_STOP=1 -q"
L=scripts/undo-wednesday; PAGE=docs/runbooks/undo-wednesday.sql
SIX="20270222996000_pause_keeps_fee_date 20270222996500_same_date 20270222997000_coach_reports 20270222997500_prayers_apart 20270222997550_rules_version 20270222997560_story_apart"
mig() { sed -E 's/^create extension .*pg_cron.*;/select 1;/I' supabase/migrations/$2.sql | $P -d $1 -f - > /dev/null; }
fresh() { $P -d postgres -c "drop database if exists $1" -c "create database $1 template $2" 2>/dev/null; }
s() { cat $L/helpers.sql "$@"; }
fresh uw_wed "$MAIN_DB"; for m in $SIX; do mig uw_wed $m; done
fresh uw_ref3 "$MAIN_DB"; for m in 20270222996000_pause_keeps_fee_date 20270222996500_same_date 20270222997000_coach_reports; do mig uw_ref3 $m; done
s $L/setup.sql | $P -d uw_wed -f - >/dev/null
s $L/run.sql $L/until-first-close.sql | $P -d uw_wed -f - 2>&1 | grep -E 'PRAYERS-APART-DATE' | sed 's/^psql:[^ ]* //' || true
fresh uw_ub uw_wed
s $L/run.sql $L/to-night.sql | $P -d uw_wed -f - >/dev/null
fresh uw_ua uw_wed
s $L/run.sql $L/to-saturday.sql | $P -d uw_wed -f - >/dev/null
fresh uw_ua2 uw_wed
case_() {  # database, from, way, pretend moment, recount
  echo; echo "=================== $1: undo $3 (pretend $4)"
  fresh $1 $2
  s $L/check.sql | $P -d $1 -v stage=before -f - 2>/dev/null
  $P -d $1 -v way=$3 -f $PAGE 2>&1 | grep -v '^$' | sed 's/^psql:[^ ]* //'
  s $L/check.sql | $P -d $1 -v stage=after -f - 2>/dev/null
  if [ "$5" = recount ]; then s $L/recount.sql | $P -d $1 -v resume="$4" -f - 2>/dev/null; fi
  echo "--- the page again:"; $P -d $1 -v way=$3 -f $PAGE 2>&1 | grep -v '^$' || true
  # app.sql prints nothing when every member opens Today (its findings go to the log report.sql prints); grep then
  # finds no line, which set -e would take for a failure.
  s $L/app.sql | $P -d $1 -v resume="$4" -f - 2>/dev/null | grep -v '^$' || true
  s $L/run.sql $L/after.sql | $P -d $1 -v resume="$4" -f - >/dev/null 2>&1
  s $L/report.sql | $P -d $1 -v resume="$4" -f - 2>/dev/null
}
case_ uw_ca uw_ub everything '2027-01-01 13:00+00'
case_ uw_cb uw_ua everything '2027-01-01 23:00+00' recount
case_ uw_cd uw_ua2 everything '2027-01-02 23:00+00' recount
case_ uw_cs uw_ub solah '2027-01-01 13:00+00'
echo; echo "=================== WHAT'S LEFT: objects that differ from what each way should give back"
obj() { $P -At -d $1 -f $L/objects.sql; }
echo "--- everything (uw_ca) against main before Wednesday:"; diff <(obj "$MAIN_DB") <(obj uw_ca) | grep '^[<>]' | cut -c1-160 || true
echo "--- solah (uw_cs) against main + 996000, 996500, 997000:"; diff <(obj uw_ref3) <(obj uw_cs) | grep '^[<>]' | cut -c1-160 || true
