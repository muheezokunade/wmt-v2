#!/usr/bin/env bash
# OLD-COPY: what copy.sh and proof.sh share. This repo's run logs are public, and a failing command can print a row (psql,
# pg_dump, pg_restore) or a file's path (aws s3 sync). So every command runs through `run`: its error text goes to a file on
# the runner, and the log gets only the step's name, its exit code and how many lines were held back. If anything was held
# back, it is printed once at the end encrypted to the Reviewer's certificate (ops/oneoff-recipient.pem), as
# scripts/go-live/private-log.sh does.
#
# COPY_QUIET=1 (the real copy): bucket and table names stay out of the log too, counts only. `name` prints a name in
# practice and a placeholder in quiet mode; the names themselves go into the held-back part.

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
held_dir() { mkdir -p "$1/held"; HELD="$1/held"; }

# run <step> <command...>: stdout as usual; stderr held back.
run() {
  local step=$1 code=0
  shift
  "$@" 2>> "$HELD/$step.log" || code=$?
  if [ "$code" -ne 0 ] || [ -s "$HELD/$step.log" ]; then
    echo "$step: exit $code, $(wc -l < "$HELD/$step.log" | tr -d ' ') line(s) held back" >&2
  fi
  return "$code"
}

# name <kind> <n> <real name>: what the log may say for a table or bucket.
name() {
  if [ -n "${COPY_QUIET:-}" ]; then
    printf '%s\n' "$1 $2: $3" >> "$HELD/names.log"
    printf '%s %s' "$1" "$2"
  else
    printf '%s' "$3"
  fi
}

# Print whatever was held back, encrypted. Called on exit.
release_held() {
  local code=$?
  if [ -n "${HELD:-}" ] && [ -d "$HELD" ] && [ -n "$(find "$HELD" -type f -size +0 2>/dev/null)" ]; then
    echo "Held back from this public log (only the Reviewer can read it):" >&2
    tar -C "$HELD" -cf - . | openssl cms -encrypt -binary -aes256 -outform PEM "${PRIVATE_LOG_RECIPIENT:-$repo_root/ops/oneoff-recipient.pem}" >&2 2>/dev/null \
      || echo "It couldn't be encrypted, so it isn't shown." >&2
  fi
  return "$code"
}

src_s3() { AWS_ACCESS_KEY_ID="$SRC_S3_KEY_ID" AWS_SECRET_ACCESS_KEY="$SRC_S3_SECRET" AWS_DEFAULT_REGION="${SRC_S3_REGION:-us-east-1}" \
  aws --endpoint-url "$SRC_S3_ENDPOINT" --no-cli-pager "$@"; }
dest_s3() { AWS_ACCESS_KEY_ID="$DEST_S3_KEY_ID" AWS_SECRET_ACCESS_KEY="$DEST_S3_SECRET" AWS_DEFAULT_REGION="${DEST_S3_REGION:-auto}" \
  aws --endpoint-url "$DEST_S3_ENDPOINT" --no-cli-pager "$@"; }
