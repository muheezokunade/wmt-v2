# Our own sign-in address (B-17): the plan

**Not done yet, and nothing here has been set up.** Muheez decides whether and when. Checked against Supabase's pages on 17 Dec 2026.

## Why

On Google's sign-in page, members see "to continue to hnrqxljywcecfucvtyrh.supabase.co", which looks like someone else's site. With our own address they'd see `auth.wemovetomorrow.com`.

## The choices

| | What members see | Cost | Work |
| --- | --- | --- | --- |
| **A. Custom domain** (my suggestion) | `auth.wemovetomorrow.com` | **$10 a month** for production, on top of Pro ([pricing](https://supabase.com/docs/guides/platform/manage-your-usage/custom-domains)) | About an hour, most of it waiting for DNS |
| **B. Google brand verification** | "We Move Tomorrow" and our logo | Free | A form, then Google's review. I couldn't find how long Google takes, so allow weeks |
| **C. Leave it** | The long address | Nothing | None |

A and B can both be done. **I suggest A after the launch, and starting B now,** because only B depends on someone else's queue.

**Why not before Sunday:** every Google sign-in goes through this address from the moment it's switched on. A mistake in step 2 would stop Google sign-in for everyone. Email codes would still work.

## What changes and what doesn't

- **Nobody is signed out by the app's new address.** The app keeps sign-ins under a fixed name (`wmt-auth` in `src/lib/supabase.ts`), not one made from the address. Supabase's page doesn't say what switching on does to sign-ins already made, so the staging run has to show it.
- **The old address keeps working,** so the Workers, scheduled jobs and scripts can stay on it.
- Email sign-in doesn't show this address, so it looks the same.
- The app's own address, `app.wemovetomorrow.com`, isn't affected.

## Steps, staging first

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

1. Is $10 a month fine for production?
2. The name: `auth.wemovetomorrow.com`? Supabase allows one per project. It also serves the database and files, so `api.` would fit too. `auth.` reads best on Google's page.
3. Shall we start Google's brand verification now?

## Sources

- Supabase: [Custom domains](https://supabase.com/docs/guides/platform/custom-domains), [cost](https://supabase.com/docs/guides/platform/manage-your-usage/custom-domains)
- Google: [Brand verification](https://support.google.com/cloud/answer/13463073)
