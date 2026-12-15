#!/usr/bin/env bash
# MG-04 rehearsal: checks mg04-rehearsal.sql's output (on stdin). Used on staging and in rehearse.sh.
set -uo pipefail
out=$(cat)
fail() { echo "MG-04 REHEARSAL FAILED: $*" >&2; exit 1; }
grep -qx 'TAP_OFF|refused: not_open' <<<"$out" || fail "the tap wasn't refused while move_me was off"
grep -qx 'TAP|queued' <<<"$out" || fail "the tap didn't queue a request"
grep -q '^BEFORE|members moved|old_app=1|v2=0|' <<<"$out" || fail "before the move, MG-02 should have her on the old app only"
! grep -q '^AFTER|.*|ok=f$' <<<"$out" || fail "a gated MG-02 check differs after the move"
grep -qx 'MG-02: every gated check matches.' <<<"$out" || fail "the mover's MG-02 assert didn't pass"
grep -qx 'MOVED|request=moved|read_only=t' <<<"$out" || fail "she wasn't moved and marked read-only"
grep -qx 'TAP_AGAIN|moved' <<<"$out" || fail "a second tap didn't say moved"
grep -qx 'RERUN|mover again|same_rows=t' <<<"$out" || fail "a second mover run changed her rows"
grep -qx 'RERUN|same day|moved|same_rows=t' <<<"$out" || fail "a forced same-day rerun changed her rows"
grep -qx 'RERUN|next day|moved|already_moved=true|same_rows=t' <<<"$out" || fail "a next-day rerun wasn't skipped as already moved"
before=$(grep '^OTHERS_BEFORE|' <<<"$out" | cut -d'|' -f2-); after=$(grep '^OTHERS_AFTER|' <<<"$out" | cut -d'|' -f2-)
[ -n "$before" ] && [ "$before" = "$after" ] || fail "other moved members' MG-02 totals changed"
grep -Eqx 'KEPT\|old_app_rows=0\|moved_rows=0\|move_me_on=(false|no switch yet)' <<<"$out" || fail "the rehearsal kept something, or move_me is on"
echo "MG-04 rehearsal: all checks passed."
