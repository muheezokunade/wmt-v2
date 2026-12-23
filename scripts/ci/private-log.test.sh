#!/usr/bin/env bash
# LOG-PRIVACY (Reviewer, #27, 23 Dec): the public run logs can't print a member's name. "Madeupname" is made up.
#   1. private-log.sh with psql and supabase failing on a name: the log has the code and place, never the name, and
#      the Reviewer's key opens the whole error. The stand-ins print what the real programs printed on 23 Dec.
#   2. With TEST_DB_URL set (mg02-compare.yml), the same with the real psql and the real move.
#   3. Every psql in the workflows that hold members' data goes through it.
set -u
fail=0
t() { if [ "$2" = "$3" ]; then echo "ok - LOG-PRIVACY: $1"; else echo "not ok - LOG-PRIVACY: $1 (have: $2, want: $3)"; fail=1; fi; }
has() { if grep -qF -- "$2" <<<"$1"; then echo yes; else echo no; fi; }
wrap=scripts/go-live/private-log.sh
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=log-privacy-test -keyout "$tmp/key.pem" -out "$tmp/cert.pem" 2>/dev/null
export PRIVATE_LOG_RECIPIENT="$tmp/cert.pem"
opened() { sed -n '/BEGIN CMS/,/END CMS/p' <<<"$1" | openssl cms -decrypt -inform PEM -inkey "$tmp/key.pem" 2>/dev/null; }

# 1. Stand-ins.
mkdir "$tmp/bin"
cat > "$tmp/bin/psql" <<'P'
#!/usr/bin/env bash
echo ' members | 3'
[ "${MODE:-}" = clean ] && exit 0
cat >&2 <<'X'
NOTICE:  00000: made: Madeupname + Othername
psql:/tmp/work/move-steps.sql:6: ERROR:  23514: new row for relation "profile_names" violates check constraint "k"
DETAIL:  Failing row contains (Madeupname, a9200000-0000-4000-8000-000000000002).
CONTEXT:  COPY old_users, line 3: "Madeupname"
X
exit 3
P
cat > "$tmp/bin/supabase" <<'P'
#!/usr/bin/env bash
echo 'Connecting to remote database...'
echo 'Applying migration 20270222310000_unique_names.sql...'
if [ "${MODE:-}" = order ]; then echo '{"_tag":"Error","error":{"code":"DbPushMissingRemoteError","message":"Found local migration files to be inserted before the last migration on remote database.","suggestion":"Madeupname"}}'; exit 1; fi
if [ "${MODE:-}" = clean ]; then echo 'NOTICE (00000): Madeupname'; echo 'Finished supabase db push.'; exit 0; fi
echo '{"_tag":"Error","error":{"code":"DbPushApplyError","message":"ERROR: new row for relation \"k\" violates check constraint \"k\" (SQLSTATE 23514)\nFailing row contains (Madeupname\t).\nAt statement: 1"}}'
exit 1
P
chmod +x "$tmp/bin/psql" "$tmp/bin/supabase"
run() { PATH="$tmp/bin:$PATH" bash "$wrap" "$@" 2>&1; }

out=$(run psql url -f move.sql); code=$?
t "psql: a failing member's name isn't in the log" "$(has "$out" Madeupname)" no
t "psql: nor a name in a notice" "$(has "$out" Othername)" no
t "psql: the log says which error, and where" "$(has "$out" 'Database error 23514 at move-steps.sql:6')" yes
t "psql: the counts still show" "$(has "$out" ' members | 3')" yes
t "psql: the step still fails, with the same code" "$code" 3
t "psql: the Reviewer's key opens the whole error" "$(has "$(opened "$out")" 'Failing row contains (Madeupname')" yes
t "psql: only the results go to stdout" "$(PATH="$tmp/bin:$PATH" bash "$wrap" psql url 2>/dev/null)" ' members | 3'
out=$(MODE=clean run psql url); t "psql: a clean run shows its results and nothing else" "$out" ' members | 3'

out=$(run supabase db push --linked); code=$?
t "supabase: a failing member's name isn't in the log" "$(has "$out" Madeupname)" no
t "supabase: the log says which migration" "$(has "$out" 'Applying migration 20270222310000_unique_names.sql')" yes
t "supabase: and which error" "$(has "$out" 'Database error 23514')" yes
t "supabase: the step still fails, with the same code" "$code" 1
t "supabase: the Reviewer's key opens the whole error" "$(has "$(opened "$out")" 'Failing row contains (Madeupname')" yes
out=$(MODE=clean run supabase db push --linked)
t "supabase: a clean run says so, and holds back notices" "$(has "$out" 'Finished supabase db push')$(has "$out" Madeupname)" yesno

out=$(MODE=order run supabase db push --linked)
t "supabase: a migration out of order is still explained" "$(has "$out" 'Found local migration files to be inserted before the last migration')$(has "$out" Madeupname)" yesno

out=$(PRIVATE_LOG_RECIPIENT="$tmp/none.pem" run psql url); code=$?
t "with no certificate it shows no name, and still fails" "$(has "$out" Madeupname)$code" no3
t "it runs nothing else" "$(run cat /etc/hostname >/dev/null; echo $?)" 2
t "the Reviewer's certificate is the one it uses" "$(openssl x509 -in ops/oneoff-recipient.pem -noout >/dev/null 2>&1; echo $?)" 0

# 2. The real psql, and the real move over a made-up member whose name the database refuses.
if [ -n "${TEST_DB_URL:-}" ]; then
  cat > "$tmp/real.sql" <<'Q'
\set ON_ERROR_STOP on
begin;
insert into auth.users (id, email) values ('a9500000-0000-4000-8000-000000000001', 'log-privacy@example.test');
insert into public.profiles (id) values ('a9500000-0000-4000-8000-000000000001') on conflict (id) do nothing;
insert into migration.old_users (id, email, is_active, is_admin, created_at)
values ('b9500000-0000-4000-8000-000000000001', 'log-privacy@example.test', true, false, '2026-03-01');
insert into migration.old_onboarding_profiles (user_id, preferred_name, gender)
values ('b9500000-0000-4000-8000-000000000001', 'Madeupname', 'female');
alter table public.profiles add constraint log_privacy_test check (first_name <> 'Madeupname');
select migration.run('log-privacy@example.test');
rollback;
Q
  plain=$(psql "$TEST_DB_URL" -X -f "$tmp/real.sql" 2>&1)
  t "real move: psql alone does print the name" "$(has "$plain" Madeupname)" yes
  out=$(bash "$wrap" psql "$TEST_DB_URL" -X -f "$tmp/real.sql" 2>&1); code=$?
  t "real move: through private-log.sh it doesn't" "$(has "$out" Madeupname)$(has "$out" log-privacy@example.test)" nono
  t "real move: the log says which error, and where" "$(has "$out" 'Database error 23514 at real.sql:10')" yes
  t "real move: it still fails" "$code" 3
  t "real move: the Reviewer's key opens it" "$(has "$(opened "$out")" Madeupname)" yes
fi

# 3. No way round it. The private one-offs already encrypt everything, so their one line is let through.
for f in go-live move-me migration-dry-run update-rehearsal; do
  bare=$(sed -E 's/^\s*#.*$//' ".github/workflows/$f.yml" | grep -E '\bpsql "' | grep -v 'private-log.sh"\? psql' \
    | grep -vF 'psql "$DB_URL" -v ON_ERROR_STOP=1 -f "scripts/oneoff/$SCRIPT" 2>&1 \')
  t "$f: every psql goes through private-log.sh" "$bare" ""
done
t "migrations: so does applying them" "$(grep -cE 'run: bash scripts/go-live/private-log.sh supabase db push --linked$' .github/workflows/migrations.yml)" 1
t "migrations: and nothing applies them without it" "$(grep -E 'supabase db push' .github/workflows/migrations.yml | grep -vE '^\s*#|private-log.sh|--dry-run')" ""
t "go-live: the owner's first name isn't in a step's printed settings" "$(grep -cF '${{ inputs.first_name }}' .github/workflows/go-live.yml)" 0
exit $fail
