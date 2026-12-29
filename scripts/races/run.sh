#!/usr/bin/env bash
# AUD-04 (#27, 17 Dec): every two-session race test, on one disposable local database.
#
# Each test used to run only on pull requests that touched its own files, so a later migration could break one and
# nobody saw it: F18-12 turned two of the money tests red on main that way. race-tests.yml now runs all of them on
# every pull request, and every push to main, that touches supabase/migrations.
#
# A new supabase/tests/*_local.sh runs here by itself, but its number of checks must be added below: a test that
# stops early, or is never counted, fails. The tests commit synthetic rows and only ever use the local database.
#   Usage: scripts/races/run.sh [folder with the tests]
set -uo pipefail
tests=${1:-supabase/tests}
db=${RACES_DB:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}
case "$db" in *@127.0.0.1:*|*@localhost:*) ;; *) echo "Local database only: refusing to run"; exit 2 ;; esac

# How many checks each one makes.
checks() {
  case "$1" in
    a01_day_close_race) echo 3 ;;
    a05_two_checkouts) echo 6 ;;
    d21_slept_off_race) echo 1 ;;
    excused_overlap_race) echo 2 ;;
    f03_day_close_race) echo 3 ;;
    f04_coin_lock) echo 2 ;;
    f18_01_buddy_lock) echo 1 ;;
    f18_03_miss_item_lock) echo 3 ;;
    f18_05_leave_lock) echo 1 ;;
    f18_11_cancel_race) echo 1 ;;
    f18_12_duplicate_checkout) echo 1 ;;
    f18_coin_paths) echo 21 ;;
    g05b_last_item_race) echo 1 ;;
    g05_shop_race) echo 2 ;;
    mt03_two_payouts_race) echo 1 ;;
    mt04_last_place_race) echo 1 ;;
    no_fee_race) echo 2 ;;
    pause_overlap_race) echo 3 ;;
    plans01_move_renewal_race) echo 2 ;;
    plans01_transfer_vs_move_race) echo 2 ;;
    plans01_two_plan_checkouts_race) echo 1 ;;
    renewal_checkout_race) echo 4 ;;
    rest_move) echo 36 ;;
    solo_race) echo 5 ;;
    end_pause_race) echo 2 ;;
    sync_later_race) echo 3 ;;
    focus_night_race) echo 2 ;;
    focus_challenges_race) echo 1 ;;
    quran_plan_race) echo 1 ;;
    *) echo 0 ;;
  esac
}
known="a01_day_close_race a05_two_checkouts d21_slept_off_race excused_overlap_race f03_day_close_race f04_coin_lock f18_01_buddy_lock f18_03_miss_item_lock f18_05_leave_lock f18_11_cancel_race f18_12_duplicate_checkout f18_coin_paths mt04_last_place_race mt03_two_payouts_race no_fee_race g05b_last_item_race g05_shop_race pause_overlap_race plans01_move_renewal_race plans01_transfer_vs_move_race plans01_two_plan_checkouts_race renewal_checkout_race rest_move solo_race sync_later_race end_pause_race focus_night_race focus_challenges_race quran_plan_race"

# The tests set their own clock, and the scheduled jobs use the real one: paused, they can't join in.
if [ "$(psql "$db" -X -qAt -c "select to_regclass('cron.job') is not null")" = t ]; then
  psql "$db" -X -qAt -v ON_ERROR_STOP=1 -c 'select cron.alter_job(jobid, active := false) from cron.job' >/dev/null || exit 2
fi

summary=${GITHUB_STEP_SUMMARY:-/dev/null}
printf '### Race tests\n\n| Test | Checks | Result |\n|---|---|---|\n' >> "$summary"
failed=0
report() { echo "$2 $1: $3"; echo "| \`$1\` | $3 | $2 |" >> "$summary"; [ "$2" = pass ] || failed=$((failed+1)); }

for name in $known; do
  [ -f "$tests/${name}_local.sh" ] || report "$name" FAIL "the test is gone"
done
for file in "$tests"/*_local.sh; do
  name=$(basename "$file" _local.sh); want=$(checks "$name")
  echo "::group::$name"
  out=$(timeout 600 bash "$file" 2>&1); rc=$?
  printf '%s\n' "$out"; echo "::endgroup::"
  passed=$(grep -cE '^ok( [0-9]+)? - ' <<<"$out"); bad=$(grep -c '^not ok' <<<"$out")
  if [ "$want" = 0 ]; then report "$name" FAIL "not listed in scripts/races/run.sh"
  elif [ $rc -eq 0 ] && [ "$bad" = 0 ] && [ "$passed" = "$want" ]; then report "$name" pass "$passed of $want"
  else report "$name" FAIL "$passed of $want passed, $bad failed, exit $rc"; grep '^not ok' <<<"$out" | sed 's/^/    /'; fi
done
[ $failed -eq 0 ] && echo "All race tests pass." || echo "$failed race test file(s) failed."
exit $(( failed > 0 ))
