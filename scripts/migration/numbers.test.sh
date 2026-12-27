#!/usr/bin/env bash
# WHATSAPP-NUMBERS: runs numbers-load.sql on a LOCAL database with every update in place, for made-up people, then takes
# them away again. Never a real database.
#   a: the old app has a WhatsApp number and a profile number: the WhatsApp one, in international form.
#   b: only the onboarding form's phone, written 234… without the plus.
#   c: only a profile number from abroad.
#   d: a profile number that can't be read.          e: no number at all.
#   f: already has a moved number: kept, never replaced.
#   g: in the file but never moved.
#   h: two numbers in one profile box, the second marked WhatsApp.   i: ten digits with the first 0 missing.
# TEST_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres bash scripts/migration/numbers.test.sh
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
case "${TEST_DB_URL:?TEST_DB_URL is needed}" in *@127.0.0.1:*|*@localhost:*|*host=/tmp*) ;; *) echo "A local database only." >&2; exit 1 ;; esac
work=$(mktemp -d); trap 'rm -rf "$work"; q -c "$cleanup" >/dev/null 2>&1 || true' EXIT
q() { psql "$TEST_DB_URL" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
fail=0
ok() { if [ "$2" = "$3" ]; then echo "ok - $1"; else echo "not ok - $1 (got '$2', want '$3')"; fail=1; fi; }
uid() { echo "8975aaaa-0000-4000-8000-0000000000$(printf %02x "'$1")"; }
old() { echo "8975bbbb-0000-4000-8000-0000000000$(printf %02x "'$1")"; }
cleanup="delete from migration.id_map where old_table = 'users' and old_id like '8975bbbb-%'; delete from auth.users where id::text like '8975aaaa-%';"

q -c "$cleanup"
for k in a b c d e f h i; do
  q -c "insert into auth.users (id, email) values ('$(uid $k)', 'numbers-$k@example.test')" \
    -c "insert into public.profiles (id) values ('$(uid $k)') on conflict do nothing" \
    -c "insert into migration.id_map (old_table, old_id, new_id) values ('users', '$(old $k)', '$(uid $k)')"
done
q -c "insert into private.moved_whatsapp (user_id, phone, source) values ('$(uid f)', '+2348000000666', 'old_app_whatsapp')"
cat > "$work/old_numbers.csv" <<CSV
old_id,source,phone
$(old a),old_app_profile_phone,0809 000 0001
$(old a),old_app_whatsapp,0803 000 0001
$(old b),old_app_onboarding_phone,2348020000002
$(old c),old_app_profile_phone,+44 7700 900123
$(old d),old_app_profile_phone,n/a
$(old f),old_app_whatsapp,0806 000 0006
$(old g),old_app_whatsapp,0807 000 0007
$(old h),old_app_profile_phone,08031110000 / 08032220000 (WhatsApp)
$(old i),old_app_onboarding_phone,8033330000
CSV
cp "$here/numbers-load.sql" "$work/"
count() { grep "^$1: " <<<"$2" | sed "s/^$1: //"; }
phone() { q -c "select coalesce((select phone || ' ' || source from private.moved_whatsapp where user_id = '$(uid $1)'), 'none')"; }

dry=$(cd "$work" && q -f numbers-load.sql)
ok "dry run: says so" "$(tail -1 <<<"$dry")" "Dry run: nothing saved."
ok "dry run: would load a, b, c, h and i" "$(count loaded "$dry")" "5"
ok "dry run: nothing saved" "$(phone a)" "none"
for line in "moved people|8" "found (a number that can be read)|6" "kept (already had one)|1" "no number|1" "couldn't be read|1" "in the file, never moved|1"; do
  ok "dry run: ${line%|*}" "$(count "${line%|*}" "$dry")" "${line#*|}"
done
ok "counts only: no number in what it prints" "$(grep -c '+[0-9]\|080\|234' <<<"$dry" || true)" "0"

real=$(cd "$work" && q -v apply=yes -f numbers-load.sql)
ok "the real one: saved" "$(tail -1 <<<"$real")" "Saved."
ok "a: the WhatsApp number first" "$(phone a)" "+2348030000001 old_app_whatsapp"
ok "b: 234… gets its plus" "$(phone b)" "+2348020000002 old_app_onboarding_phone"
ok "c: a number from abroad" "$(phone c)" "+447700900123 old_app_profile_phone"
ok "d: one that can't be read isn't saved" "$(phone d)" "none"
ok "e: no number" "$(phone e)" "none"
ok "h: the one marked WhatsApp" "$(phone h)" "+2348032220000 old_app_profile_phone"
ok "i: the 0 put back" "$(phone i)" "+2348033330000 old_app_onboarding_phone"
ok "f: never replaced" "$(phone f)" "+2348000000666 old_app_whatsapp"

again=$(cd "$work" && q -v apply=yes -f numbers-load.sql)
ok "a second run loads nothing" "$(count loaded "$again")" "0"
ok "and keeps the six" "$(count "kept (already had one)" "$again")" "6"

echo "bad,old_app_whatsapp,0803 000 0009" | sed '1i old_id,source,phone' > "$work/old_numbers.csv"
sed -i '2s/old_app_whatsapp/somewhere_else/' "$work/old_numbers.csv"
if (cd "$work" && q -f numbers-load.sql >/dev/null 2>&1); then ok "a source it doesn't know stops it" "ran" "refused"; else ok "a source it doesn't know stops it" "refused" "refused"; fi

exit $fail
