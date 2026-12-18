#!/usr/bin/env bash
# AUD2-10: one row of the production readiness table. Usage: readiness-row.sh <check> PASS|FAIL|WARN <detail>
# Appends to $READINESS_TABLE (a TSV). The detail must never hold a secret value: names, yes/no, counts and ages only.
set -euo pipefail
table="${READINESS_TABLE:?}"
status="$2"
case "$status" in PASS|FAIL|WARN) ;; *) echo "readiness-row: status must be PASS, FAIL or WARN" >&2; exit 2 ;; esac
printf '%s\t%s\t%s\n' "$1" "$status" "${3:-}" | tr -d '\r' >> "$table"
icon=$([ "$status" = PASS ] && echo ok || { [ "$status" = WARN ] && echo warn || echo FAIL; })
echo "${icon} ${1}: ${3:-}"
