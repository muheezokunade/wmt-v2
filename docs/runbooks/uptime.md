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
- **Alerts:** Sentry emails new issues to the project's members by default. Check this under Alerts → the default "Notify on new issue" rule.

## Uptime: what runs today (interim)

- **What:** `.github/workflows/uptime.yml` runs every 15 minutes. It checks `https://wmt-v2.pages.dev/today` and the production files Worker's `/v1/health`, three tries each.
- **Alerts:** a failed run makes GitHub email whoever last changed that schedule.
- **Limits:** GitHub can delay scheduled runs, and it pauses schedules after 60 days without repository activity. So this is a stop-gap.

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
5. **Then:** delete `.github/workflows/uptime.yml` in a small pull request, or keep it as a second check.
