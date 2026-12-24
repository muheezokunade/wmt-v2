# Error reports and uptime (F-08)

## Sentry: errors (set up)

- **Organisation:** `we-move-tomorrow`, EU data region.
- **Projects:**
  - `wmt-v2-app`: the app. Its DSN is the repo variable `VITE_SENTRY_DSN`.
  - `wmt-v2-workers`: Workers. Its DSN is the repo variable `SENTRY_DSN`.
- **Environments:** reports are tagged `staging` (PR previews, `wmt-files-staging`) or `production` (main, `wmt-files-production`). The app's reports also carry the git commit.
- **What is sent:**
  - only errors (no tracing, no session replay)
  - no personal data: no email, IP address, cookies, headers, request bodies or query strings
  - the member's random account id
- **Check it works:**
  - **App:** open `/dev/sentry` on a preview and tap **Send a test error**. It shows an event id. In Sentry → `wmt-v2-app` → Issues, find "WMT test error".
  - **Worker (staging only):** open `https://wmt-files-staging.<account>.workers.dev/v1/debug/sentry`. It answers 500 on purpose. In Sentry → `wmt-v2-workers` → Issues, find "WMT files Worker test error".
- **What is sampled, and why (AUD2-11):** Sentry's free plan has a monthly quota, and once noisy app errors use it up, the watchdog's alerts stop too. So:
  - **App, production:** all errors are sent during the beta (AUD3-SENTRY, 18 Dec 2026). After the first busy week of January 2027, `PRODUCTION_SAMPLE_RATE` in `src/lib/monitoring.ts` goes back to 25% (0.25). Previews and staging always send all of them.
  - **App, everywhere:** known noise is dropped before sending: the device going offline, aborted fetches, errors thrown by browser extensions, and `ResizeObserver loop`. The same error from the same device is sent once per 10 minutes. `src/lib/monitoring.test.ts` tests this filter.
  - **Workers:** never sampled or filtered (`sampleRate: 1` in `workers/shared/sentry.ts`), so job failures and watchdog alerts always arrive.
  - When checking with `/dev/sentry`, wait 10 minutes before sending the same test error from the same device again.
- **Alerts:** Sentry emails new issues to the project's members by default. Check this under Alerts → the default "Notify on new issue" rule.

## Uptime: a scheduled check (F-07)

- **What:** `.github/workflows/uptime.yml` runs every 10 minutes and by hand (Actions → Uptime → Run workflow). It checks `https://wmt-v2.pages.dev/today` and the production files Worker's `/v1/health`, three tries each.
- **Why it's scheduled now:** DEC-31 kept it manual because Actions minutes on a private repository are limited. The repository is public, so scheduled minutes are free.
- **Alert:** a failed run. GitHub marks it red, and AP-06 (#280) opens or updates one issue.

## The watchdog: every scheduled job, every 5 minutes (AUD-05)

- **Why:** GitHub ran the two checks below only once or twice a day on 14 to 17 Dec, though both ask for every 10 minutes.
- **What:** the Worker `workers/watchdog` asks the database `read_job_health()` every 5 minutes. When a job is late, missing or failing, or the database doesn't answer twice in a row, its run fails and **Sentry emails Muheez**: "WMT watchdog: wmt-close-due-days is late".
- **How many emails:** one when a problem starts, one more each day it lasts, and a new one when the problem changes.
- **What to do:** the message names the job. Open Supabase → Integrations → Cron for a `wmt-` job, or Cloudflare → Workers → Logs for `notify_sender` and `payments_*`.
- **Where:** staging from `main` (`watchdog-worker.yml`); production is the Go live step `watchdog`. Jobs whose Worker isn't running there are left out.
- **Sign-in emails (EMAIL-LIMIT):** it also counts the people sent a sign-in code in 24 hours (`sign_in_codes_sent()`), and says so from 70. Codes come out of 100 emails a day on the free plan, about 1.2 each, and staging sends through the same account. **What to do:** ask newcomers to tap Continue with Google, which needs no email, and don't ask for codes on staging. If the app reports "the mail service refused an email", the day's emails have run out.
- **If the watchdog itself stops,** it leaves no receipt, and the check below reports `watchdog: late` on its next run.
- **Crons:** it uses one on staging and one on production, so the account uses 4 of Workers Free's 5.

## Job health: every scheduled job and the ledger (F-07)

- **What:** `.github/workflows/job-health.yml` runs every 10 minutes and by hand. `scripts/ops/job-health.mjs` asks the database `read_job_health()` (each job's last good run against its `max_age` in `private.job_expectations`) and `read_ledger_integrity()` (coin and XP totals against the ledger). It prints job names and counts only.
- **It fails when:** a job is late, missing or failing (its last two runs failed), the ledger is off, or the database doesn't answer.
- **Alert:** the failed run. AP-06 (#280) opens or updates one issue. To see why, open the run: its summary lists each problem.
- **Today it checks staging.** Staging Workers have no cron (A-03), so `notify_sender` and `payments_*` are left out there.
- **Go-live switch (Muheez approves):** point the job at the `production` environment, set `ALLOW_PRODUCTION: 'true'` and remove `IGNORE_JOBS`. The script refuses production without that switch.
- **Drill:** `.github/workflows/f07-job-health.yml` forces the close to fail on a local stack and checks the health check turns red.

## Independent watchdog alarm (AUD2-02)

Muheez can set this up without Sentry after the Reviewer confirms migration
`20270221640000` and the watchdog deployment in that environment.

1. In Cloudflare Workers, copy the public Workers.dev URL for `wmt-watchdog-staging`.
   Use the root path `/`. A browser GET should return HTTP 200 and
   `[{"job":"watchdog","state":"ok"}]`. Investigate a 500 before setup.
2. In UptimeRobot Free, verify your email under **Alert contacts**. Choose
   **New monitor → Keyword** and name it **WMT staging watchdog**. Paste the URL
   without credentials, use GET every **5 minutes** and select **alert when
   keyword is absent**. Enter exactly `"state":"ok"`, including the double quotes.
3. Select your verified email for downtime and recovery. Save, use the contact
   test to check your inbox and confirm the first poll shows **Up**. Leave the
   scheduled Worker running. At go-live repeat with the production watchdog URL
   and a distinct monitor name after its deployment is confirmed.

A late, missing or failing job returns HTTP 500 with just the affected job names
and states. A failed database check reports watchdog state `unknown`. Check the
Worker cron and database connectivity first in that case. Polling never records
a run. A watchdog receipt older than ten minutes is late, so allow up to another
five minutes for the next poll. Staging excludes the unscheduled payments and
notification jobs. An unreachable Worker also trips this monitor.

## Uptime: UptimeRobot (needs Muheez: a new free account)

The tracker names UptimeRobot (free plan: 50 monitors, 5-minute checks, email alerts). Creating the account is Muheez's to do.

1. Sign up at uptimerobot.com with the WMT admin email, on the **Free** plan. Turn on 2FA, and save the login in the password manager.
2. Under **Alert contacts**, add Muheez's email. Optionally add the second admin.
3. Add these monitors, all of type **HTTP(s)**, checked every 5 minutes:

   | Name | URL | Keyword (optional) |
   | --- | --- | --- |
   | WMT app | `https://wmt-v2.pages.dev/today` (later `https://app.wemovetomorrow.com/today`) | `id="root"` |
   | WMT files Worker | `https://wmt-files-production.<account>.workers.dev/v1/health` | `"ok":true` |
   | Paystack webhook | Added when the webhook Worker exists (PAY tasks) | |

4. **Check it works:** pause the app monitor's URL by changing it to `/nowhere-404`. Wait for the alert email, then put the URL back.
5. **Then:** `.github/workflows/uptime.yml` keeps checking every 10 minutes as a second check.
