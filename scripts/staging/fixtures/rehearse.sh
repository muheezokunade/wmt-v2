#!/usr/bin/env bash
# Rehearses the fixtures on a fresh LOCAL database (pull requests), then runs Claude 2's proofs on
# them, so "green" means the fixtures really pass those proofs' guards, and that a reset lets a
# proof run again. Never touches staging.
set -euo pipefail
DB="$1"
here="$(cd "$(dirname "$0")" && pwd)"
staging="$here/.."
for kind in renew replay trial story; do
  psql "$DB" -X -q -v ON_ERROR_STOP=1 -c "insert into auth.users (id, email) values (gen_random_uuid(), 'wmt-staging-$kind@example.test') on conflict do nothing"
done
echo '== First run'; psql "$DB" -X -v ON_ERROR_STOP=1 -f "$here/fixtures.sql"
echo '== Second run (the same)'; psql "$DB" -X -v ON_ERROR_STOP=1 -f "$here/fixtures.sql"

check() { # $1 = label, $2 = SQL that must return t
  if [ "$(psql "$DB" -X -qAt -v ON_ERROR_STOP=1 -c "$2")" = t ]; then echo "ok: $1"; else echo "FAILED: $1"; exit 1; fi
}
check 'one subscription each, renew/replay/story active with no card, trial trialing' "
  select bool_and(n = 1) and bool_and(ok) from (
    select count(s.id) as n, bool_and(case when u.email like '%trial%' then s.status = 'trialing' else s.status = 'active' and s.payment_method_id is null end) as ok
      from auth.users u left join public.subscriptions s on s.user_id = u.id where u.email ~ '^wmt-staging-' group by u.id) x"
check 'welcome finished for all four' "select count(*) = 4 from public.onboarding o join auth.users u on u.id = o.user_id where u.email ~ '^wmt-staging-' and o.completed_at is not null"
check 'story has 14 closed days, yesterday met' "
  select count(*) = 14 and bool_or(r.day = private.member_date(r.space_id, r.user_id) - 1 and r.status = 'met')
    from public.day_results r join auth.users u on u.id = r.user_id where u.email = 'wmt-staging-story@example.test'"

echo '== Claude 2: renewal_days on Renewfix'; psql "$DB" -X -v ON_ERROR_STOP=1 -v first_name=Renewfix -f "$staging/prove-renewal-days.sql"
echo '== Reset, then renewal_days again'; psql "$DB" -X -q -v ON_ERROR_STOP=1 -f "$here/fixtures.sql" >/dev/null
check 'reset: Renewfix active again, yesterday open' "
  select s.status = 'active' and s.failed_attempts = 0 and not exists (select 1 from public.day_results r where r.user_id = u.id)
    from auth.users u join public.subscriptions s on s.user_id = u.id where u.email = 'wmt-staging-renew@example.test'"
psql "$DB" -X -v ON_ERROR_STOP=1 -v first_name=Renewfix -f "$staging/prove-renewal-days.sql"
echo '== Claude 2: replay_test_webhook on Replayfix'; psql "$DB" -X -v ON_ERROR_STOP=1 -v first_name=Replayfix -f "$staging/prove-webhook-replay.sql"
echo 'Rehearsal passed.'
