# Goal-Setting Night: the sign-in watch (Wednesday 30 December, from 20:55)

For the Reviewer, during the call. One problem a section: what people see, how you'll see it, the first five minutes, and the
tool that already does it. Nothing here is new: every workflow, page and setting named exists today. No limits' numbers are
written here on purpose; they are in `supabase/auth.json` and `brevo-steps.md`.

**The one line for the call, whatever goes wrong:** "Use **Continue with Google** with the same email you joined with. It needs
no code. Inside Instagram or another app, tap ⋯ and open the page in Chrome or Safari first."

## Before 20:55 (10 minutes)

- **Auth email settings, production, run at 18:00 with the evening choice** (`auth-config.yml`, `codes_per_address`). Open
  the run and check it's green. It goes back with the morning choice at 07:05 on Thursday.
- **Open, side by side:** Admin home on production (the "Sign-in emails are running low" line appears there when it matters),
  Sentry → `wmt-v2-app` → Issues, sorted by last seen; Supabase → production → Logs → Auth; GitHub → Actions.
- **Run Sign-in timing once** (`sign-in-timing.yml`, production, 1 hour). It gives a baseline to compare against later.
- **Run Undo release with "look"** (`undo-release.yml`). Note the live deployment id. Nothing should be released before
  Thursday 00:30 (the freeze), so it's only there in case.
- **Uptime** (`uptime.yml`): its last runs are green.

## 1. Codes come late, or not at all

- **People see:** no email, or one minutes later, sometimes in Spam. After a minute the page says "Code not here yet?" and
  offers Google. An old code fails with "Only the code in the newest email does".
- **You see:** people saying so on the call. Supabase's Auth log shows the requests answered; Sign-in timing shows Supabase
  answering quickly, so the wait is on the mail side. The admin home's "running low" line if many codes went today. Brevo's
  own page (Muheez's account) shows emails held or queued.
- **First five minutes:**
  1. Say the call line. Add: "Check Spam, and use only the newest email."
  2. Run Sign-in timing for the last hour. Supabase quick and codes still late: it's Brevo holding them (`brevo-steps.md`,
     "The limits"). Supabase slow: go to section 7.
  3. Ask Muheez to look at Brevo for held emails or an "under review" notice.
- **Tool:** `sign-in-timing.yml`; Admin home; `brevo-steps.md`. **Going back to Resend** (`brevo-steps.md`, 2 minutes) is
  Muheez's, with his key, only if Brevo refuses or holds everything.

## 2. "We can't send sign-in emails right now"

- **People see:** that message (the email limit or the mail service refusing), with Google offered.
- **You see:** Sentry issue "Sign-in codes: the mail service refused an email" (a refusal); or, for the limit, Supabase's Auth
  log answering the code requests with a rate-limit error and no Sentry issue.
- **First five minutes:**
  1. Say the call line: Google needs no email.
  2. A refusal: ask Muheez to look at Brevo (section 1, step 3).
  3. Don't change the limit in Supabase by hand. It lives in `supabase/auth.json` and goes out only through
     `auth-config.yml`, and only with Muheez's yes.
- **Tool:** Sentry; Supabase Auth log; `auth-config.yml`.

## 3. The robot check fails

- **People see:** "We couldn't check this browser just now. Try again, or continue with Google." Since #1047 a check that
  hangs is asked again by itself at 30 seconds, so "Sending…" no longer sits for long.
- **You see:** people saying so; Supabase's Auth log refusing code requests for the captcha; Cloudflare → Turnstile → the
  widget's numbers (Muheez's account) showing many unsolved.
- **First five minutes:**
  1. Say the call line. "Try again" works for most.
  2. Everyone failing: check Cloudflare's status page, then the widget's domain list (`turnstile.md`, "Turning it on").
  3. Turning the robot check off is a production Supabase setting: Muheez's call, not during the first five minutes.
- **Tool:** `turnstile.md`.

## 4. Too many requests

- **People see:** "Too many codes asked for. Continue with Google, or wait a minute and try again", or "A code was sent moments
  ago". Many people on one phone network can share one internet address, so a busy call reaches the per-address limit.
- **You see:** people on the same network reporting it together; Supabase's Auth log answering with a rate-limit error.
- **First five minutes:**
  1. Say the call line, and "wait a minute before asking again; each new code stops the last one".
  2. Check the 18:00 run of `auth-config.yml` was green and had the evening choice. If it didn't run, run it now
     (production, the evening choice).
- **Tool:** `auth-config.yml`.

## 5. Google's page doesn't open, or Google fails

- **People see, by case:**
  - Inside Instagram or another app's browser: the card "Open in Chrome or Safari", with steps and "Copy the link".
  - On Join: "Google didn't open. Try again, or get a code by email."
  - Back from Google: "Google sign-in isn't working right now" (exchanging Google's answer failed on our side) or "Google sign-in didn't
    finish" (anything else, such as backing out).
  - The wrong Google account: "Your place is saved with … / You signed in with …" and **Sign in with the first one**.
- **You see:** people saying so; Supabase's Auth log showing errors from the Google provider.
- **First five minutes:**
  1. Inside an app: "tap ⋯, Open in browser, then Continue with Google."
  2. Two emails shown: "tap **Sign in with the first one**".
  3. "Isn't working right now" for everyone: the email code is the way for now. Tell Muheez, who holds the Google console.
- **Tool:** the app's own screens; Supabase Auth log. No setting is changed during the call.

## 6. "WMT couldn't open", or a blank page

- **People see:** the start-up screen "WMT couldn't open. Check your connection, then try again", with **Try again**. "Still
  opening…" first if it's slow.
- **You see:** `uptime.yml` red (every 10 minutes; a red run opens one issue), UptimeRobot's email if it's set up (`uptime.md`), a jump in Sentry.
- **First five minutes:**
  1. Open the app in a private window, then run Uptime by hand.
  2. Down for you too: check Cloudflare's and Supabase's status pages, and tell Muheez.
  3. Only if a release happened since 18:00 and it broke this: `undo-release.yml` back to the id you noted (only you start it;
     `deployment-safety.md`, "Undoing a release by hand"). With the freeze there should be none.
  4. On the call: "close the tab and open it again; the app's own Try again also works".
- **Tool:** `uptime.yml`; `undo-release.yml`.

## 7. The database is slow

- **People see:** "Sending…" and "Signing you in…" that last, Today slow to fill, "We couldn't confirm a code was sent"
  (a code may still arrive: they check their email first).
- **You see:** Sign-in timing much slower than the baseline you took before 20:55; the watchdog's email through Sentry when a
  scheduled job runs late; Supabase → production → Reports (Database, Auth).
- **First five minutes:**
  1. Run Sign-in timing for the last hour, and compare with the baseline.
  2. Look at Supabase's Reports and status page. Start no one-off or heavy read on production during the call.
  3. On the call: "it's slow, not broken: wait for the email before asking again". Google goes through the same server, so it's
     slow too.
  4. Still slow after five minutes: tell Muheez.
- **Tool:** `sign-in-timing.yml`; the watchdog (Sentry); Supabase Reports.

## After the call

Note in #830 what happened, with times and counts only, no names. The evening choice goes back on Thursday at 07:05
(`auth-config.yml`, the morning choice).
