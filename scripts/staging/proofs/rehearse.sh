#!/usr/bin/env bash
# Staging proofs, rehearsed on a FRESH LOCAL database (every migration applied by `supabase db start`)
# on each pull request that changes them, so a green check means the SQL really ran. Never staging:
# it refuses any database that isn't on this machine. Test accounts are made straight in auth.users,
# which only a local database allows; on staging, account.mjs uses the Auth admin API instead.
#   bash scripts/staging/proofs/rehearse.sh postgresql://postgres:postgres@127.0.0.1:54322/postgres
set -euo pipefail
DB="${1:?Pass the local database URL}"
case "$DB" in *@127.0.0.1:*|*@localhost:*) ;; *) echo "Rehearsals run on a local database only." >&2; exit 1 ;; esac
cd "$(dirname "$0")"
q() { psql "$DB" -X -qAt -v ON_ERROR_STOP=1 "$@"; }
fail() { echo "REHEARSAL FAILED: $*" >&2; exit 1; }
account() {   # a local test account, as the Auth admin API would make it
  q -c "insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
        values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '$1', now(), now(), now())
        returning id" | head -1
}

echo "== D-11: next address, a new member and a moved member"
first=$(q -f next-address.sql)
[ "$first" = "qa-proof+1@example.test" ] || fail "first address was $first"
new_id=$(account "$first")
second=$(q -f next-address.sql)
[ "$second" = "qa-proof+2@example.test" ] || fail "second address was $second"
moved_id=$(account "$second")
psql "$DB" -X -v ON_ERROR_STOP=1 -v user_id="$new_id" -v kind=new -f d11-member.sql
psql "$DB" -X -v ON_ERROR_STOP=1 -v user_id="$moved_id" -v kind=moved -v first_name=Maryam -v gender=sister -f d11-member.sql
[ "$(q -c "select count(*) from public.onboarding where user_id = '$new_id'")" = 0 ] || fail "the new member has an onboarding row (they'd skip step 1)"
[ "$(q -c "select count(*) from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt' where m.user_id = '$new_id' and m.status = 'active'")" = 1 ] || fail "the new member isn't an active WMT member"
[ "$(q -c "select from_old_app from public.onboarding where user_id = '$moved_id'")" = t ] || fail "the moved member isn't marked from_old_app"
[ "$(q -c "select count(*) from public.buddy_family_members where user_id = '$moved_id'")" = 1 ] || fail "the moved member has no family"

echo "== D-11: refuses an account that isn't a qa-proof address"
real_id=$(account "someone@example.com")
if psql "$DB" -X -q -v ON_ERROR_STOP=1 -v user_id="$real_id" -v kind=new -f d11-member.sql 2>/dev/null; then fail "made a non-test account a member"; fi
[ "$(q -c "select count(*) from public.memberships where user_id = '$real_id'")" = 0 ] || fail "the refused account got a membership"

echo "== D-11: the check, and a sign-in address by first name"
psql "$DB" -X -v ON_ERROR_STOP=1 -v first_name=maryam -f d11-check.sql
[ "$(q -v first_name=Maryam -f signin-email.sql)" = "$second" ] || fail "signin-email didn't find Maryam's address"
if q -v first_name=Nobody -f d11-check.sql 2>/dev/null; then fail "picked a member who doesn't exist"; fi

echo "== G-17: a prayer city by first name"
psql "$DB" -X -v ON_ERROR_STOP=1 -v first_name=Maryam -v city=London -f g17-city.sql
[ "$(q -c "select prayer_city || '|' || prayer_country || '|' || prayer_method from public.profiles where id = '$moved_id'")" = "London|United Kingdom|3" ] || fail "London wasn't set"
psql "$DB" -X -q -v ON_ERROR_STOP=1 -v first_name=Maryam -v city=Abuja -f g17-city.sql >/dev/null
[ "$(q -c "select prayer_city || '|' || prayer_country from public.profiles where id = '$moved_id'")" = "Abuja|Nigeria" ] || fail "Abuja wasn't set"
if psql "$DB" -X -q -v ON_ERROR_STOP=1 -v first_name=Maryam -v city=Paris -f g17-city.sql 2>/dev/null; then fail "accepted a city it doesn't know"; fi

echo "== G-03: balances rebuilt from the ledgers"
space=$(q -c "select id from public.spaces where slug = 'wmt'")
q -c "insert into public.coin_ledger (space_id, user_id, amount, reason, key) values ('$space', '$moved_id', 20, 'rehearsal', 'rehearsal:c1')" >/dev/null
q -c "insert into public.xp_ledger (space_id, user_id, amount, reason, key) values ('$space', '$moved_id', 50, 'rehearsal', 'rehearsal:x1')" >/dev/null
out=$(psql "$DB" -X -v ON_ERROR_STOP=1 -v first_name=Maryam -f g03-balances.sql); echo "$out"
grep -q '^MATCH:' <<< "$out" || fail "balances that follow the ledgers didn't match"
q -c "update public.member_stats set coins = coins + 1 where user_id = '$moved_id'" >/dev/null
grep -q '^MISMATCH:' <<< "$(psql "$DB" -X -v ON_ERROR_STOP=1 -v first_name=Maryam -f g03-balances.sql)" || fail "a stored balance off by one wasn't caught"
q -c "update public.member_stats set coins = coins - 1 where user_id = '$moved_id'" >/dev/null

echo "== G-04: the Green belt, then the backfill report"
psql "$DB" -X -v ON_ERROR_STOP=1 -v first_name=Maryam -f g04-green.sql
[ "$(q -c "select xp from public.member_stats where user_id = '$moved_id'")" = 4001 ] || fail "not moved to 4,001 XP"
[ "$(q -c "select count(*) from public.member_belts where user_id = '$moved_id' and belt = 'green' and seen_at is null")" = 1 ] || fail "no Green belt waiting to be celebrated"
if psql "$DB" -X -q -v ON_ERROR_STOP=1 -v first_name=Maryam -f g04-green.sql 2>/dev/null; then fail "gave proof XP twice"; fi
out=$(psql "$DB" -X -v ON_ERROR_STOP=1 -f g04-belt-report.sql); echo "$out"
grep -q '^NOBODY LOST A BELT' <<< "$out" || fail "the report found someone below a belt"
q -c "delete from public.member_belts where user_id = '$moved_id' and belt = 'green'" >/dev/null
grep -q '^SOMEONE IS BELOW A BELT' <<< "$(psql "$DB" -X -v ON_ERROR_STOP=1 -f g04-belt-report.sql)" || fail "a missing Green belt wasn't caught"

echo "== G-06: a test certificate that verifies"
out=$(psql "$DB" -X -v ON_ERROR_STOP=1 -v first_name=Maryam -f g06-certificate.sql); echo "$out"
code=$(sed -n 's/^VERIFY CODE: //p' <<< "$out")
[[ "$code" =~ ^WMT-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{2}$ ]] || fail "no certificate code came back ($code)"
[ "$(q -c "set role anon; select (public.verify_certificate('$code') ->> 'valid') || '|' || (public.verify_certificate('$code') ->> 'first_name')")" = "true|Maryam" ] \
  || fail "the code doesn't verify for anyone signed out"

echo "== G-19: missed-day donations against the Money totals"
out=$(psql "$DB" -X -v ON_ERROR_STOP=1 -v first_name=Maryam -f g19-donations.sql); echo "$out"
grep -q '^MATCH:' <<< "$out" || fail "the donation totals didn't match"
[ "$(q -c "select count(*) || '|' || count(*) filter (where status = 'confirmed') || '|' || count(*) filter (where status = 'open') from public.miss_items where member_id = '$moved_id' and kind = 'donation'")" = "4|3|1" ] \
  || fail "expected 3 confirmed and 1 unpaid proof donation"
[ "$(q -c "select count(*) from public.money_entries where user_id = '$moved_id' and category = 'Charity'")" = 1 ] || fail "no personal gift"
grep -q '^MATCH:' <<< "$(psql "$DB" -X -v ON_ERROR_STOP=1 -v first_name=Maryam -f g19-donations.sql)" || fail "a second run didn't match"
[ "$(q -c "select count(*) from public.miss_items where member_id = '$moved_id' and kind = 'donation'")" = 8 ] || fail "a second run didn't find free days"
q -c "update public.space_settings set module_money = false where space_id = (select id from public.spaces where slug = 'wmt')" >/dev/null
if psql "$DB" -X -q -v ON_ERROR_STOP=1 -v first_name=Maryam -f g19-donations.sql >/dev/null 2>&1; then fail "ran with Money switched off"; fi
q -c "update public.space_settings set module_money = true where space_id = (select id from public.spaces where slug = 'wmt')" >/dev/null

echo "== D-20: two extension requests, the owner's decisions, then the check"
psql "$DB" -X -v ON_ERROR_STOP=1 -v first_name=Maryam -f d20-extensions.sql
[ "$(q -c "select count(*) from public.extension_requests where user_id = '$moved_id' and status = 'pending'")" = 2 ] || fail "expected two pending requests"
[ "$(q -c "select count(*) from public.notifications where url = '/admin/extensions'")" = 0 ] || fail "the owner was pushed"
if psql "$DB" -X -q -v ON_ERROR_STOP=1 -v first_name=Maryam -f d20-extensions.sql >/dev/null 2>&1; then fail "made a second membership"; fi
grep -q '^WAITING:' <<< "$(psql "$DB" -X -v ON_ERROR_STOP=1 -v first_name=Maryam -f d20-check.sql)" || fail "undecided requests weren't WAITING"
# The owner decides, as Admin → Extensions does: approve the donation for 10 days on, decline the renewal.
q -c "update public.memberships set role = 'owner' where user_id = '$new_id'" >/dev/null
donation=$(q -c "select id from public.extension_requests where user_id = '$moved_id' and kind = 'donation'")
renewal=$(q -c "select id from public.extension_requests where user_id = '$moved_id' and kind = 'renewal'")
q >/dev/null <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub', '$new_id', 'role', 'authenticated')::text, true);
set local role authenticated;
select public.decide_extension('$donation', true, current_date + 10, 'Staging proof');
select public.decide_extension('$renewal', false, null, 'Staging proof');
commit;
SQL
out=$(psql "$DB" -X -v ON_ERROR_STOP=1 -v first_name=Maryam -f d20-check.sql); echo "$out"
grep -q '^DONE:' <<< "$out" || fail "the decisions didn't check out"
q -c "update public.miss_items set due_at = (select deadline from public.extension_requests where id = '$donation') where id = (select miss_item_id from public.extension_requests where id = '$donation')" >/dev/null
if psql "$DB" -X -q -v ON_ERROR_STOP=1 -v first_name=Maryam -f d20-check.sql >/dev/null 2>&1; then fail "an approval that didn't move the deadline wasn't caught"; fi

echo "== F-09: Paystack test mode against our payments and invoices, read-only"
space=$(q -c "select id from public.spaces where slug = 'wmt'")
open_invoice=$(q -c "insert into public.invoices (space_id, user_id, amount_kobo, status) values ('$space', '$moved_id', 500000, 'open') returning id" | head -1)
for row in "f9r-clean|" "f9r-ours-only|" "f9r-reversed-there|" "f9r-invoice-open|$open_invoice"; do
  ref=${row%%|*}; inv=${row#*|}
  q -c "insert into public.payments (space_id, user_id, reference, amount_kobo, status, paid_at, verified_at, invoice_id)
        values ('$space', '$moved_id', '$ref', 500000, 'success', now() - interval '1 hour', now() - interval '1 hour', nullif('$inv', '')::uuid)" >/dev/null
done
# PAY-05: a second payment, paid five minutes later, as a webhook records it (pending, then paid).
q -c "insert into public.payments (space_id, user_id, reference, amount_kobo, status) values ('$space', '$moved_id', 'f9r-second', 500000, 'pending');
      update public.payments set status = 'success', paid_at = now() - interval '55 minutes', verified_at = now() - interval '55 minutes' where reference = 'f9r-second'" >/dev/null
listing=$(q -c "select jsonb_build_object('from', now() - interval '48 hours', 'to', now() + interval '1 minute', 'transactions', jsonb_build_array(
  jsonb_build_object('reference', 'f9r-clean', 'status', 'success', 'amount', 500000, 'currency', 'NGN'),
  jsonb_build_object('reference', 'f9r-theirs-only', 'status', 'success', 'amount', 500000, 'currency', 'NGN'),
  jsonb_build_object('reference', 'f9r-reversed-there', 'status', 'reversed', 'amount', 500000, 'currency', 'NGN'),
  jsonb_build_object('reference', 'f9r-second', 'status', 'success', 'amount', 500000, 'currency', 'NGN'),
  jsonb_build_object('reference', 'f9r-invoice-open', 'status', 'success', 'amount', 500000, 'currency', 'NGN')))")
reports_before=$(q -c "select count(*) from public.payment_reconciliations")
out=$(psql "$DB" -X -qAt -v ON_ERROR_STOP=1 -v listing="$listing" -f f09-reconcile.sql); echo "$out"
grep -q '^SUMMARY|.*|listed=5|.*|ok=false|' <<< "$out" || fail "F-09 summary"
grep -qx 'ITEM|missing_in_wmt|f9r-theirs-only|ours=none' <<< "$out" || fail "F-09 didn't flag the one paid at Paystack but missing here"
grep -qx 'ITEM|missing_in_paystack|f9r-ours-only' <<< "$out" || fail "F-09 didn't flag the one here but not at Paystack"
grep -qx 'ITEM|status_mismatch|f9r-reversed-there|paystack=reversed|wmt=success|invoice=none' <<< "$out" || fail "F-09 didn't flag the reversal at Paystack"
grep -qx 'ITEM|status_mismatch|f9r-invoice-open|paystack=success|wmt=success|invoice=open' <<< "$out" || fail "F-09 didn't flag the open invoice"
grep -q '^ITEM|possible_duplicate|f9r-second|other=' <<< "$out" || fail "PAY-05 didn't flag the second payment"
if grep -q '^ITEM|[a-z_]*|f9r-clean' <<< "$out"; then fail "F-09 flagged a payment that matches"; fi
grep -qx 'KEPT|reports=0|audit=0' <<< "$out" || fail "F-09 kept a report or audit row"
[ "$(q -c "select count(*) from public.payment_reconciliations")" = "$reports_before" ] || fail "F-09 left a report behind"

echo "== MG-04: Move me, end to end on a synthetic old-app copy, rolled back"
mg04_id=$(account "qa-proof+904@example.test")
psql "$DB" -X -q -v ON_ERROR_STOP=1 -v user_id="$mg04_id" -v kind=new -f d11-member.sql >/dev/null
out=$(psql "$DB" -X -qAt -v ON_ERROR_STOP=1 -v user_id="$mg04_id" -f mg04-rehearsal.sql); echo "$out"
bash mg04-check.sh <<< "$out" || fail "MG-04 rehearsal"
if psql "$DB" -X -qAt -v ON_ERROR_STOP=1 -v user_id="$real_id" -f mg04-rehearsal.sql >/dev/null 2>&1; then fail "MG-04 rehearsed a non-test account"; fi

echo "Rehearsal passed."
