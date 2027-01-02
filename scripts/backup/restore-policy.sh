#!/usr/bin/env bash
restore_mode() {
  case "$1:$2" in
    staging:t|production:t) echo full ;;
    production:f) echo empty ;;
    *) return 1 ;;
  esac
}

# Staging's archives only: a production backup is tested exactly as it is, and a pull request's dry
# run (no archive) has already put the schedules back, before its new migrations.
tests_need_migration_schedules() { [ "$1" = staging ]; }

# This repo's logs are public. A production restore says whether things match, never how many there are,
# and keeps the test suite's own messages, which can quote rows, out of the log.
log_is_counts_free() { [ "$1" != staging ]; }

# How many of the updates its own tests expect the saved project hadn't been given yet. Nothing when the backup doesn't say
# (older ones don't).
behind_by() {
  local line version count=0
  line=$(grep '^applied=' "$1") || return 0
  [ "$line" != 'applied=' ] || return 0
  for version in $(sed -n 's/^migrations=//p' "$1"); do
    [[ " ${line#applied=} " = *" $version "* ]] || count=$((count + 1))
  done
  echo "$count"
}

backup_tests() {
  [[ "$1" =~ ^[0-9a-f]{40}$ ]] || return 1
  echo "$1"
}
