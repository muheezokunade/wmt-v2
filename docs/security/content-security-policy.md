# The browser's block list (Content-Security-Policy)

AUD-07. Every page comes with a list of the addresses this app may load code, pictures and sound from, and send data to. The browser refuses everything else. If someone ever gets a script onto a page, it can't run or send anything away.

## Where it lives

- **`scripts/security/csp.ts`** makes the list during the build and writes it into `dist/_headers`. It isn't typed into `public/_headers`, because Supabase's and the Workers' addresses differ between staging and production, and the small scripts in `index.html` are allowed by fingerprints that change with them.
- **The voice-note encoder** has its own, tighter list in `public/_headers`. It's the only place allowed to run WebAssembly.
- **`src/lib/policyReports.ts`** tells Sentry when something is stopped: the rule and the site's name, once per visit. Browser extensions are left out.

## What's on the list

| Address | What for |
|---|---|
| This site | The app |
| Supabase, the files, payments, Quran, notify and registration Workers, Sentry | From the build's own settings |
| `*.r2.cloudflarestorage.com` | Members' photos and voice notes (short-lived links) |
| `js.paystack.co`, `checkout.paystack.com`, `standard.paystack.co`, `api.paystack.co` | Paying. Read from Paystack's published package, `@paystack/inline-js` 2.28.4 |
| `applepay.cdn-apple.com`, `pay.google.com` | Loaded by Paystack when a phone offers Apple Pay or Google Pay |
| `challenges.cloudflare.com` | Turnstile, at sign-in |
| `accounts.google.com/gsi/…` (script, frame, connect, style) | B-17: Google's own sign-in button. **Only in a build with it switched on** (`VITE_GOOGLE_BUTTON=true`); otherwise absent |
| `verses.quran.foundation` and four recitation hosts | Quran fonts and recitations. The same hosts as `workers/quran` |
| `api.aladhan.com` | Prayer times |

**Styles written into the page are allowed.** React and Paystack both need them, and a style can't run code.

## Adding an address

Add it in `scripts/security/csp.ts`, under the one rule that needs it. The sign that one is missing: a Sentry error starting "Blocked by the Content-Security-Policy", with the rule and the site in it.

## If it stops something members need

1. GitHub > Settings > Environments > `production` (or `staging`) > add the variable **`CSP_MODE`** with the value **`report`**.
2. Run the Deploy workflow again. The list now blocks nothing and still reports to Sentry. Installed apps pick it up at their next version check.
3. Add the missing address, then delete the variable and deploy again.
