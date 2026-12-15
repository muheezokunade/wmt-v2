#!/usr/bin/env bash
restore_mode() {
  case "$1:$2" in
    staging:t|production:t) echo full ;;
    production:f) echo empty ;;
    *) return 1 ;;
  esac
}

backup_tests() {
  [[ "$1" =~ ^[0-9a-f]{40}$ ]] || return 1
  echo "$1"
}
