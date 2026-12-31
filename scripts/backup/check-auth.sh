#!/usr/bin/env bash
# Only inside the disposable stack. Rotate a synthetic account's password locally.
set -euo pipefail
local_db="postgresql://supabase_admin:postgres@127.0.0.1:54322/postgres"
if [ "$1" != staging ]; then
  # Production: yes or no, never how many (the log is public).
  test "$(psql "$local_db" -XAt -v ON_ERROR_STOP=1 -c "
    select exists (select from auth.users) and exists (select from auth.identities) and exists (select from cron.job)")" = t ||
    { echo 'Accounts, sign-in methods or jobs are missing'; exit 1; }
  echo 'Accounts, sign-in methods and jobs are present.'
  exit 0
fi
psql "$local_db" -XAt -v ON_ERROR_STOP=1 -c "
  select 'users', count(*) from auth.users union all
  select 'identities', count(*) from auth.identities union all
  select 'jobs', count(*) from cron.job"
anon=$(supabase status -o json 2>/dev/null | jq -er '.ANON_KEY')
password=$(openssl rand -hex 24)
member=$(psql "$local_db" -XqAt -v ON_ERROR_STOP=1 <<SQL
update auth.users set encrypted_password = extensions.crypt('$password', extensions.gen_salt('bf'))
where id = (
  select u.id from auth.users u join auth.identities i on i.user_id = u.id
  join public.profiles p on p.id = u.id
  where u.email ~ '^qa-e2e([+]pr[0-9]+)?@example[.]test$'
    and i.provider = 'email' and u.email_confirmed_at is not null
  order by u.created_at desc limit 1
) returning id, email;
SQL
)
test -n "$member" || { echo 'Missing restored staging QA identity'; exit 1; }
jq -nc --arg email "${member#*|}" --arg password "$password" '{email:$email,password:$password}' |
  curl -fsS --max-time 15 --noproxy '*' -H "apikey: $anon" -H 'Content-Type: application/json' \
    --data-binary @- 'http://127.0.0.1:54321/auth/v1/token?grant_type=password' |
  jq -e --arg id "${member%|*}" '.user.id == $id and (.access_token | length > 0)' >/dev/null
echo 'Restored staging QA identity signed in on loopback.'
