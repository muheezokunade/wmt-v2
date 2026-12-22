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

backup_tests() {
  [[ "$1" =~ ^[0-9a-f]{40}$ ]] || return 1
  echo "$1"
}
