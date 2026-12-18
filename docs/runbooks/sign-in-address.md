# Our own sign-in address (B-17): the plan

**Not done yet, and nothing here has been set up.** Muheez decides whether and when. Checked against Supabase's and Google's pages on 17 and 18 Dec 2026.

**18 Dec update: infrastructure must cost $0** (Muheez), so A below is out. The $0 route is **D, Google's own sign-in button**, with B alongside it. See "D" and "What I suggest now".

**18 Dec: Muheez chose D, with B alongside.** D is built and **switched off**. It goes on after the real-phone test, using the "Switching D on" steps below.

## Why

On Google's sign-in page, members see "to continue to hnrqxljywcecfucvtyrh.supabase.co", which looks like someone else's site, and the address bar shows that address for a moment on the way. With our own address they'd see `auth.wemovetomorrow.com`.

**Email sign-in is already ours.** The code email comes from `no-reply@send.wemovetomorrow.com` through Resend, and both templates (`supabase/templates/`) carry only the 8-digit code, with no link to any Supabase address. Nothing changes there, and Resend needs nothing.

## The choices

| | What members see | Cost | Work |
| --- | --- | --- | --- |
| **A. Custom domain** (my suggestion) | `auth.wemovetomorrow.com` | **$10 a month** for production, on top of Pro ([pricing](https://supabase.com/docs/guides/platform/manage-your-usage/custom-domains)) | About an hour, most of it waiting for DNS |
| **B. Google brand verification** | "We Move Tomorrow" and our logo | Free | A form, then Google's review. I couldn't find how long Google takes, so allow weeks |
| **C. Leave it** | The long address | Nothing | None |
| **D. Google's own sign-in button** ("Sign in with Google" from Google's script, then `signInWithIdToken`) | "Sign in to wemovetomorrow.com with google.com" in Chrome (FedCM), and the member never leaves the app for `supabase.co` | Free | One app PR, plus two settings in Google's console |

**B's catch:** others whose Google sign-in goes through `supabase.co` report that brand verification is rejected. An unverified screen shows `supabase.co`, which doesn't match the name on the home page, and `supabase.co` sits in the authorised domains but isn't theirs ([one report](https://discuss.google.dev/t/oauth-branding-verification-stuck-name-mismatch-due-to-supabase-callback-domain-no-trust-safety-email-received/389007)). So B may not succeed on its own.

## What I suggest now ($0)

1. **D after the beta has settled, before 1 Jan,** tried on staging and on a real iPhone and Android first. Keep today's Google button as the fallback for a phone where Google's script doesn't load.
2. **B at the same time.** With D the redirect no longer goes through `supabase.co`, which removes B's catch.
3. **A only if Muheez later allows $10 a month.** The steps below stay for then.

## D: Google's own sign-in button, step by step

The app shows Google's button (or One Tap). Google gives the app an ID token, and the app hands it to Supabase with `supabase.auth.signInWithIdToken({ provider: 'google', token, nonce })`. Supabase checks it against our web client ID ([Supabase's guide](https://supabase.com/docs/guides/auth/social-login/auth-google)).

**Muheez (his accounts):**
1. **Google Cloud console → Clients → our web client → Authorised JavaScript origins:** add `https://app.wemovetomorrow.com` and staging's address. Keep the redirect URIs as they are, so today's button keeps working.
2. **Supabase → Authentication → Google:** our web client ID is already there. Leave "Skip nonce check" **off**, because the app sends a nonce.

**One app PR (a builder):**
- Load `https://accounts.google.com/gsi/client` only on the sign-in page, and add Google's addresses to `public/_headers` (script, frame, connect and style sources, as Google's setup page lists).
- A nonce per attempt: its SHA-256 goes to Google and the raw value to Supabase.
- The same "stay signed in" and welcome steps as today's Google sign-in.
- A switch, off by default, so it can be turned on after the phone test.

**Risks:**
- **Signed-in members:** none. Sign-ins stay under `wmt-auth`, and the same Google account maps to the same member, because Supabase matches Google's account ID, not the route.
- **iPhone, especially the app added to the home screen:** Google's script and popups behave differently there. That is why the old button stays as the fallback, and why a real-phone test comes before switching on.
- **PR previews:** every preview has its own address, which can't all be added to Google's list. Test D on staging and locally; previews keep today's button.
- **Undo:** switch it off. Nothing on Supabase or Google has to be removed.

**Why not before Sunday:** every Google sign-in goes through this address from the moment it's switched on. A mistake in step 2 would stop Google sign-in for everyone. Email codes would still work.

## Switching D on (after the beta, after the phone test)

The build decides, so a change takes a deploy (re-run the last `main` deploy).

| Repository variable | What it does |
| --- | --- |
| `GOOGLE_WEB_CLIENT_ID` | The web client's ID (public): the same client Supabase's Google provider uses. Without it the button stays off. |
| `GOOGLE_BUTTON_TEST_BRANCH` | One branch whose PR preview has the button, for the phone test (for example `google-button-test`, at `https://google-button-test.wmt-v2.pages.dev`). Every other preview keeps today's button. |
| `GOOGLE_BUTTON_ON` = `true` | Production has the button. Unset or anything else: off. |

1. **Muheez, Google Cloud console → Clients → our web client → Authorised JavaScript origins:** add `https://app.wemovetomorrow.com` and the test preview's address. Keep the redirect URIs, so today's button keeps working.
2. **Muheez, Supabase (production and staging) → Authentication → Sign In / Providers → Google:** the web client ID is already in "Client IDs". Leave **"Skip nonce check" off**.
3. **Phone test** on the test preview, on an iPhone (in Safari and from the home screen) and on an Android: sign in with Google, sign out, sign in again. Each time it should be the same member.
4. Set `GOOGLE_BUTTON_ON` to `true` and re-run the last `main` deploy. **To undo it,** delete the variable and re-run the deploy; today's button comes back.

The app loads Google's script only on the sign-in page, and only in a build with the button on. Google's addresses are in the Content-Security-Policy only then. If the script is blocked or takes over 6 seconds, today's button stays.

## A: what changes and what doesn't (parked)

- **Nobody is signed out by the app's new address.** The app keeps sign-ins under a fixed name (`wmt-auth` in `src/lib/supabase.ts`), not one made from the address. Supabase's page doesn't say what switching on does to sign-ins already made, so the staging run has to show it.
- **The old address keeps working,** so the Workers, scheduled jobs and scripts can stay on it.
- Email sign-in doesn't show this address, so it looks the same.
- The app's own address, `app.wemovetomorrow.com`, isn't affected.

## A: steps, staging first (parked: $10 a month)

Staging costs another $10 a month while its domain is on. It's charged by the hour, so a one-day trial costs about 33 cents. It needs a paid plan too. **If staging stays on the Free plan, it can't be tried there,** and the first run is on production at a quiet hour.

Muheez does these himself: they need the Supabase, Google and Cloudflare accounts. `<ref>` is the project's reference. Supabase's page writes these commands with `--remote=<ref>`; if the CLI refuses `--project-ref`, use that (`supabase domains --help` says which).

1. **Register the name.** `supabase domains create --project-ref <ref> --custom-hostname auth.wemovetomorrow.com`. It prints a TXT record.
2. **Google first, before anything is switched on.** Google Cloud console → Credentials → our web client → Authorised redirect URIs. **Add** `https://auth.wemovetomorrow.com/auth/v1/callback` and **keep** the `supabase.co` one.
3. **Two DNS records in Cloudflare,** both "DNS only" (grey cloud). Supabase's page doesn't mention Cloudflare; grey is the safe choice, because Supabase has to issue the certificate itself:
   - CNAME `auth` → `<ref>.supabase.co`
   - TXT `_acme-challenge.auth` → the value from step 1
4. **Verify.** `supabase domains reverify --project-ref <ref>`, again every few minutes until it passes. The certificate can take 30 minutes.
5. **Switch on.** `supabase domains activate --project-ref <ref>`. Google sign-in uses the new address from this moment.
6. **Check at once,** before step 7:
   - sign in with Google on an iPhone and an Android;
   - sign in with an email code;
   - open the app on a phone that was already signed in: still signed in.
7. **Point the app at it (a small PR).** `deploy.yml` builds `VITE_SUPABASE_URL` from the project reference. It would read a new variable, `SUPABASE_PUBLIC_URL`, and fall back to today's address. Not urgent, because both addresses work.

**To undo it:** `supabase domains delete --project-ref <ref>`, and remove the variable if step 7 was done. Leave the `supabase.co` address in Google's list, so sign-in goes straight back to how it was.

## Decisions for Muheez

1. **D (free):** build it after the beta settles and switch it on before 1 Jan, after a real-phone test?
2. **B (free):** start Google's brand verification at the same time?
3. A stays parked unless $10 a month is ever allowed.

## Sources

- Supabase: [Custom domains](https://supabase.com/docs/guides/platform/custom-domains), [cost](https://supabase.com/docs/guides/platform/manage-your-usage/custom-domains)
- Google: [Brand verification](https://support.google.com/cloud/answer/13463073), [Sign in with Google for the web](https://developers.google.com/identity/gsi/web/guides/overview), [FedCM: One Tap shows the site's domain](https://developers.google.com/identity/gsi/web/guides/fedcm-migration)
