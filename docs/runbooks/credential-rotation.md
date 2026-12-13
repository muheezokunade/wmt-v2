# Credential rotation (F-19, #272)

How to swap each credential WMT v2 holds without downtime, and how to check the old one is refused.
Do every rotation on **staging first**. Production (`hnrqxljywcecfucvtyrh`) needs Muheez's yes and a
quiet hour. Never paste a key into chat, an issue, a commit or a log; workflows mask keys with
`::add-mask::`.

## When to rotate

- At once when a key may have been exposed: committed, pasted, printed in a log, on a lost laptop,
  or held by someone who has left. Treat "may have" as "has".
- When the secret scan (`.github/workflows/secret-scan.yml`) or GitHub push protection reports a
  real key. Rotate first, then add the fingerprint to `.gitleaksignore`, never the other way round.
- Otherwise every 6 months for the keys marked **routine** below.

## Where each credential lives and who reads it

| Credential | Kept in | Read by | Routine |
|---|---|---|---|
| Supabase secret key (`sb_secret_…`) or legacy `service_role` JWT | Supabase project; fetched at deploy time by `supabase projects api-keys`, never stored in GitHub | Workers `notify`, `payments`, `registration` as `SUPABASE_SERVICE_KEY`; deploy and test workflows | yes |
| Supabase publishable key (`sb_publishable_…`) or legacy `anon` JWT | Supabase project; fetched at build time | The app (`VITE_SUPABASE_ANON_KEY`), Workers `files`, `quran` | no (public by design) |
| `SUPABASE_ACCESS_TOKEN` (Management API) | GitHub Environment secret | Deploy, migration, backup and staging workflows | yes |
| `SUPABASE_DB_PASSWORD` | GitHub Environment secret | Migration, backup and staging workflows | yes |
| `PAYSTACK_SECRET_KEY` | GitHub Environment secret, then a Worker secret | Worker `payments` | yes |
| `PAYSTACK_WEBHOOK_SECRET` | GitHub Environment secret, then a Worker secret | Worker `payments` (accepts two signatures while a secret rotates) | yes |
| `VAPID_PRIVATE_KEY` and `VAPID_PUBLIC_KEY` | GitHub Environment secret and variable | Worker `notify`; the app (public key) | no, see below |
| `QF_CLIENT_SECRET` and `QF_CLIENT_ID` | GitHub Environment secrets | Worker `quran` | yes |
| `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` (bucket-scoped) | GitHub Environment secrets, then Worker secrets | Worker `files` | yes |
| `R2_BACKUPS_*`, `BACKUP_AGE_IDENTITY` | GitHub Environment secrets | `backups.yml` | yes |
| `CLOUDFLARE_API_TOKEN` | GitHub Environment secret | Deploy workflows | yes |
| Google OAuth client secret | Supabase Auth settings | Supabase Auth (Continue with Google) | yes |
| Sentry DSN | GitHub variable | The app and Worker `files` | no (public by design) |

## Before any rotation

1. Find every reader in the table above. A Worker keeps the value it was deployed with until it is
   redeployed or its secret is replaced.
2. Make sure staging is green: `CI`, the Worker health routes, and the preview end-to-end run.
3. Post on #27 which credential you are rotating, on which environment, and when.

## Supabase secret key (the one most worth rehearsing)

The legacy `service_role` JWT can only be replaced by rotating the project's JWT secret. That also
replaces the anon key and **signs every member out**. New-style secret keys can be added and revoked
one at a time, and every Worker already sends them correctly (`apikey` header only, no `Bearer`).

**Gap to close first:** `deploy.yml` and `workers.yml` pick the key with
`[.[] | select(.name == "service_role")] + [.[] | select(.type == "secret")] | .[0]`. That prefers the
legacy JWT whenever it still exists, and with two secret keys present it takes whichever comes first.
To rotate without downtime, deploys must prefer `type == "secret"` and pick a named key
(for example, the key named `workers`), so the new key can be added under that name before the old
one is removed. Until that change lands, rotate with the legacy JWT secret only in an emergency,
knowing it signs everyone out.

Once deploys pick a named secret key:
1. In the Supabase dashboard (Settings, API Keys), create a secret key named `workers-next`.
2. Rename the old `workers` key to `workers-old`, and `workers-next` to `workers`.
3. Redeploy `notify`, `payments` and `registration` (the `workers.yml` workflow). Check each Worker's
   health route reports the database as reachable.
4. Revoke `workers-old`. Check that a request with the old key gets 401, and that the Workers'
   health routes still pass.
5. When no reader uses the legacy JWTs, disable them in the dashboard.

## Paystack keys

Owned by Builder (Claude 2) (payments lane); only the outline is here.
- **Secret key:** roll it in the Paystack dashboard, update `PAYSTACK_SECRET_KEY` in the GitHub
  Environment, and redeploy `payments`. Paystack keeps the old key valid only briefly, so do this in
  one sitting and check a test-mode checkout afterwards.
- **Webhook secret:** set the new secret on the Worker alongside the old one (the handler accepts
  either signature), switch it in Paystack, confirm a test event verifies, then remove the old one.

## The others

- **`SUPABASE_ACCESS_TOKEN`:** create a new personal access token, update the GitHub Environment
  secret, run one read-only workflow (for example `staging-checks.yml`), then delete the old token.
- **`SUPABASE_DB_PASSWORD`:** reset it in the dashboard, update the secret, and run
  `migration-dry-run.yml`. Anything holding the old connection string stops working at once, so
  check `backups.yml` on its next run.
- **R2 keys:** create a new bucket-scoped token, update both secrets, redeploy `files`, upload a
  test file as a synthetic member, then delete the old token. Do the same for the backup keys with
  `backups.yml`.
- **`CLOUDFLARE_API_TOKEN`:** create the new token with the same permissions, update the secret,
  run a deploy, then roll the old token.
- **`QF_CLIENT_SECRET`:** ask Quran Foundation for a new secret, update it, redeploy `quran`, and
  open a page of the reader.
- **Google OAuth client secret:** add a second secret in Google Cloud, put it in Supabase Auth
  settings, test Continue with Google with a synthetic account, then delete the old one.
- **VAPID keys:** rotating them invalidates every existing push subscription, so members must
  allow notifications again. Rotate only when the private key is exposed, and then plan a message
  to members, which needs Muheez's yes.

## Checking a rotation worked

For each credential: (1) the new one works, shown by its reader's health route or a test action,
and (2) the old one is refused. Record both checks in the #27 post, with workflow run links and no
values.
