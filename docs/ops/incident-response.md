# Incident response (F-21, #274)

One page for when something is wrong on the live app: a leaked key, a hijacked admin, bad charges,
reminders going wrong, or a bad deploy. Stop the harm first, then find the cause. Never paste a key,
code or password into chat, an issue, a commit or a log.

## Who is told

- **Muheez decides** every step on production (project `hnrqxljywcecfucvtyrh`) and anything members
  see or pay. Alerts reach him by email: failed Uptime and Job health runs (AP-06 opens one GitHub
  issue), Sentry new-issue emails and UptimeRobot. Whether the second admin is also alerted is open on #260.
- **Builders and the Reviewer** work the fix on staging and post on #27. Nobody messages members
  except Muheez, through the WMT WhatsApp groups.

## The first 15 minutes

1. **Write it down** on #27 (or a new issue if it's sensitive): what you saw, when, and the link to the
   failed run or Sentry issue. Keep the notes going; they become the write-up.
2. **Decide how bad it is.** Money or member data at risk, or the app down for everyone: act now.
   One screen broken: fix forward with a normal PR.
3. **Stop the harm** with the matching step below, smallest first. Each one can be undone.
4. **Tell Muheez** what you did and what members might notice. He decides whether members hear
   about it, and what they're told.

## Stop the harm

| Problem | Step | Undo |
|---|---|---|
| Bad charges or a Paystack problem | Pause checkouts for every Space: set `payments_checkout` to `enabled = false` in `public.platform_flags` as the service role (exact SQL in [deployment-safety.md](../runbooks/deployment-safety.md#pausing-a-capability-without-a-deploy-f-13-feature-flags)). Members see "Payments are paused. Nothing was charged." | Set `enabled = true`. Don't delete the row: a missing row means off (AUD2-08) |
| Card renewals or retries charging wrongly | Also stop the payments Worker's schedule: Cloudflare dashboard, Workers, `wmt-payments` (production), Settings, Triggers, delete the cron | The next deploy of `workers.yml` puts the cron back |
| Reminders sending wrongly | Cloudflare dashboard, Workers, `wmt-notify` (production), Settings, Triggers, delete the cron. Nothing more is sent | The next deploy puts it back |
| Uploads abused | Pause `file_uploads` the same way as checkouts | Same |
| Bad deploy | The production gate in `deploy.yml` rolls back by itself when its smoke check fails. By hand: run `undo-release.yml` from main (docs/runbooks/deployment-safety.md), or Cloudflare dashboard, Pages, `wmt-v2`, Deployments, the last good one, Rollback. The database stays as it is; fix forward. Rehearsed by [f13-rollback-drill.yml](../../.github/workflows/f13-rollback-drill.yml) on `wmt-rollback-drill` | Deploy again from main |
| A leaked key | Rotate it: [credential-rotation.md](../runbooks/credential-rotation.md) has where each key lives, who reads it and how to swap it. Leaked means rotate now, even if unsure | None needed |

## A hijacked account (member or admin)

1. **Block sign-in:** Supabase dashboard, Authentication, Users, the account, **Ban user**.
2. **End every session now:** in the SQL editor, `delete from auth.sessions where user_id = '<account id>';`.
   The API's session check (`session_guard`, F-19) refuses their tokens at once, not in an hour. A member
   can do the same for themselves with "Sign out everywhere". Both are tested by
   `scripts/security/session-revocation.mjs`.
3. **Admin or owner:** remove the role with `set_member_role` from another owner. Then delete their
   authenticator under Authentication, Users, the account, MFA factors, so a new one has to be set up.
4. Check `audit_log` for what the account did since the first sign of trouble (role changes, refunds,
   feature flags, payments marked paid). Undo each one with Muheez.
5. Lift the ban only after the person has a new password or Google sign-in.

## Afterwards

- Turn back on what you paused, and check Uptime, Job health and a test-mode checkout are green.
- Within two days, post a short write-up on #27: what happened, how long it lasted, who was affected,
  what stopped it, and the one change that stops it happening again (filed as an issue).
