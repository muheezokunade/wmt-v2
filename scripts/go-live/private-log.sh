#!/usr/bin/env bash
# LOG-PRIVACY (Reviewer, #27, 23 Dec): this repo's run logs are public, and a database error can quote a member's row
# ("Failing row contains (their name, …)"). Every step that touches members runs its command through this.
#
#   bash scripts/go-live/private-log.sh psql "$DB_URL" -f move.sql
#   bash scripts/go-live/private-log.sh supabase db push --linked
#
#   psql       its results (stdout) show as usual, so a script must still print counts only. Its errors and notices
#              (stderr) don't: the log gets each error's code and place, "Database error 23514 at move-steps.sql:6".
#   supabase   shows only which migrations it applies, whether it finished, each error's code, and its own two fixed
#              refusals about migrations that are out of order or missing.
#
# Everything held back is encrypted to the Reviewer's certificate (ops/oneoff-recipient.pem), as the private one-offs
# are, and printed as ciphertext. The command's exit code is kept. What this script says itself goes to stderr, so a
# caller can still capture psql's results.
set -uo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
recipient=${PRIVATE_LOG_RECIPIENT:-$here/ops/oneoff-recipient.pem}
umask 077
held=$(mktemp) || exit 1
trap 'rm -f "$held"' EXIT

kind=${1:-}
case "$kind" in
  psql)
    shift
    # verbose: every error line then carries its code. The place is the file name alone, never the message.
    psql -v VERBOSITY=verbose "$@" 2> "$held"
    code=$?
    sed -nE 's/^(psql:([A-Za-z0-9._\/-]+):([0-9]+): )?(ERROR|FATAL|PANIC):  ([0-9A-Z]{5}): .*$/Database error \5 at \2:\3/p' "$held" \
      | sed -E 's/ at :$//; s/ at .*\// at /' >&2
    ;;
  supabase)
    "$@" 2>&1 | tee "$held" \
      | sed -unE 's/^(Applying migration [0-9]+_[A-Za-z0-9_-]+\.sql).*$/\1/p; s/^.*(Finished supabase db push|Remote database is up to date|Found local migration files to be inserted before the last migration on remote database|Remote migration versions not found in local migrations directory).*$/\1/p; s/^.*\(SQLSTATE ([0-9A-Z]{5})\).*$/Database error \1/p' >&2
    code=${PIPESTATUS[0]}
    ;;
  *) echo "private-log.sh runs psql or supabase only." >&2; exit 2 ;;
esac

if [ "$code" -ne 0 ]; then echo "::error::The command stopped (exit $code). The reason is in the encrypted part below." >&2; fi
# A clean run of supabase only lists what is already shown; a failure, or anything psql said, is kept.
if [ -s "$held" ] && { [ "$kind" = psql ] || [ "$code" -ne 0 ]; }; then
  echo "Held back from this public log (only the Reviewer can read it):" >&2
  openssl cms -encrypt -binary -aes256 -outform PEM -in "$held" "$recipient" >&2 2>/dev/null \
    || echo "It couldn't be encrypted, so it isn't shown." >&2
fi
exit "$code"
