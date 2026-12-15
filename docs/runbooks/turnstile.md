# Turnstile on sign-in (F-11)

What it does: before Supabase sends a sign-in code, the browser gets a one-use token from
Cloudflare Turnstile and sends it with the request. Supabase Auth checks the token with Cloudflare
and refuses the request without one, so a script that asks for thousands of codes sends no email.
Most people never see anything (managed mode, "interaction-only"); a suspicious browser gets a
small check box at the bottom of the page.

Muheez decided this on 13 Dec (#27). The keys are his: he creates them in his own Cloudflare
account and types them in himself. **No key value goes in this repo, a PR, an issue or a chat.**
The site key is public by design (it ships in the page), but it still goes in the GitHub variable
only, so there is one place to change it.

## What is covered, and what is not

| Entry point | Checked by Supabase |
| --- | --- |
| Email code request (`/auth/v1/otp`) | Yes |
| Password sign-in, sign-up, password reset (used only by local CI) | Yes, when captcha is on |
| Continue with Google | **No.** Supabase Auth does not check captcha on OAuth sign-in. Google's own sign-in screen is the gate there, and it sends no email from us, so it cannot be used to flood inboxes. |

## Turning it on (staging first)

Order matters. Captcha in Supabase applies to every build that talks to staging: staging-test and
every PR preview. A build without this change (or without the site key) sends no token, so once
captcha is on it cannot request a code. Google sign-in keeps working.

Done on 13 Dec: steps 1 and 2 (#27, Reviewer 19:50 Lagos).

1. **Create the widget.** Cloudflare dashboard → **Turnstile** (left menu, under your account,
   not a zone) → **Add widget**.
   - Widget name: `WMT sign-in`.
   - Hostnames: `wmt-v2.pages.dev` (Cloudflare includes its subdomains, which covers
     pull-request previews and release candidates) and `app.wemovetomorrow.com`, so production
     needs no second widget.
   - Widget mode: **Managed**.
   - Pre-clearance: **No**.
   - **Create**. Cloudflare shows a **Site key** and a **Secret key**. Leave the page open.
2. **Give the site key to the build.** GitHub → the repo → **Settings** → **Environments** →
   **staging** → **Environment variables** → **Add environment variable**.
   - Name: `VITE_TURNSTILE_SITE_KEY`. Value: paste the **Site key**. **Add variable**.
   - It is a *variable*, not a secret: the site key is public. Never put the secret key here.
3. **Wait for the Reviewer's word.** Step 4 stays off until **#392 is merged into main AND
   staging-test has been rebuilt on main**. Before that, turning captcha on refuses code requests
   from staging-test and from every PR preview built without #392's token. The Reviewer tells
   Muheez when it is safe. A quick check then: on staging-test's sign-in page there is no visible
   change, and the browser's network tab shows a request to `challenges.cloudflare.com` when you
   press **Send me a code**.
4. **Switch captcha on in staging Supabase** (only after step 3). Supabase dashboard → the **staging** project →
   **Authentication** → **Attack Protection** → **Enable Captcha protection** on →
   provider **Turnstile by Cloudflare** → paste the **Secret key** → **Save**.
5. **Check it.** On the preview, sign in with a code as normal: the code arrives. Then from any
   terminal, a request with no token is refused (no email is sent):
   ```
   curl -s -X POST "https://<staging-ref>.supabase.co/auth/v1/otp" \
     -H "apikey: <staging anon key>" -H "content-type: application/json" \
     -d '{"email":"captcha-check@example.com"}'
   ```
   expect `"error_code":"captcha_failed"`.

To turn it off fast: step 4, switch **Enable Captcha protection** off. The site key can stay.

## Production (go-live, B-15)

Same widget (it already lists `app.wemovetomorrow.com`). At go-live: step 2 with the
**production** GitHub environment, a production deploy that includes #392, then step 4 on the
production Supabase project.

## Things that change once captcha is on

- `scripts/send-test-codes.mjs` (manual staging capacity check) is refused: it sends no token.
  Switch captcha off for the run, or run it locally.
- e2e signs in with an admin link (service role), not a code request, so it is not affected.

## Local and CI

- `supabase/config.toml` keeps captcha **off**, because local CI scripts sign in with a password.
- `.github/workflows/f11-turnstile.yml` turns it on for one job with Cloudflare's published
  always-pass test secret, and checks: 20 code requests with no token send 0 emails; one with
  Cloudflare's dummy token is accepted and sends its code. `scripts/security/f11-turnstile.mjs`.
- Locally, with no `VITE_TURNSTILE_SITE_KEY`, the app sends no token and nothing loads from
  Cloudflare. To try the widget locally use Cloudflare's test site key `1x00000000000000000000AA`
  (always passes) in `.env.local`.
