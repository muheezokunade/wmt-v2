# wmt-v2

WMT v2: the rebuild of We Move Tomorrow as a multi-Space platform. WMT is Space number one.

The old app (`muheezokunade/wmt`) is frozen. Read it, never change it.

## Which document wins

- **01 Engineering Design** wins on engineering: stack, data model, security, Paystack, migration.
- **07 App Spec** wins on look, screens and feature behaviour. A feature 07 does not describe is not in v2.
- **03 Copy Deck** is for wording only, and only where it agrees with 07.
- The Master prompt in 02 Rebuild Prompts is not used.
- Work is picked from the Tasks tab of the WMT Rebuild Tracker.

## Stack

React 18, TypeScript, Vite, React Router, TanStack Query. Hosted on Cloudflare Pages. Database and sign-in on Supabase (from F-02). Files on Cloudflare R2, webhooks and senders on Cloudflare Workers.

Colours, fonts and components come only from 07 App Spec Part A. No black-and-gold anywhere.

## Run it

```bash
nvm use        # Node 22
npm ci
npm run dev
```

| Script | What it does |
| --- | --- |
| `npm run dev` | Local dev server |
| `npm run build` | Type check and production build into `dist/` |
| `npm run typecheck` | TypeScript only |
| `npm run lint` | ESLint |
| `npm test` | Vitest unit tests |

## How work lands

- One tracker task per branch and pull request. Never push straight to `main`.
- Every pull request runs CI (`.github/workflows/ci.yml`: type check, lint, tests, build, a 200 KB budget on the JavaScript to open the app) and gets a Cloudflare Pages preview link.
- Test every change at 390, 820 and 1440 px wide before the task is marked Done.
- Never use real member data or live Paystack keys in staging.

## Database

Supabase Postgres, two projects on the Free plan until the switch (DEC-01): `wmt-v2-staging` (ref `ymyijyrbcnudogecvacd`) and `wmt-v2-prod` (ref `hnrqxljywcecfucvtyrh`), both in eu-west-2.

- Migrations live in `supabase/migrations/` and are applied only by CI (`.github/workflows/migrations.yml`), never by hand in production.
- Every pull request that touches `supabase/` applies all migrations to a fresh local Postgres and does a dry run against staging.
- A merge to `main` applies them to staging. Production is applied with **Actions > Database migrations > Run workflow > production**, from `main` only.
- Both projects have automatic API access for new tables turned off and RLS on by default, so every migration grants the access it needs.
- The Supabase CLI version is pinned in the workflow (`SUPABASE_CLI_VERSION`). Locally: `npx supabase@2.122.1 db start` applies every migration to a local database.

## Deploys

`.github/workflows/deploy.yml` deploys `main` to production and every pull request to a preview, then comments the preview link on the pull request. It needs:

- `CLOUDFLARE_API_TOKEN`: a repository **secret** (Pages Edit and Workers Scripts Edit, this account only).
- `CLOUDFLARE_ACCOUNT_ID`: a repository **variable** (not secret).

Both were added on 30 Nov (see the accounts handover doc). The first run creates the Pages project `wmt-v2`; the app is then at `https://wmt-v2.pages.dev` and each pull request at `https://<branch>.wmt-v2.pages.dev`.

The build also needs Supabase's public settings. The deploy workflow reads them for each build: pull request previews use the **staging** project and `main` uses **production** (`SUPABASE_PROJECT_REF` per GitHub environment, plus the `SUPABASE_ACCESS_TOKEN` secret). To sign in locally, put the staging values in `.env.local`:

```bash
VITE_SUPABASE_URL=https://<staging-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<staging anon or publishable key>
```

End-to-end checks (QA-01, AP-04): on every pull request, `.github/workflows/e2e-local.yml` starts Supabase inside the runner (every migration on the branch, then `supabase/seed.sql`), serves the branch's build with `wrangler pages dev`, and runs Playwright (`e2e/`) at 390, 820 and 1440 px, in three parts side by side, each with its own local Supabase. The test members are made by `e2e/setup-*.mjs` and `.sql` against that local stack only; nothing touches staging and no secret is used. Every main screen is saved as a screenshot, pushed to the `e2e-screens` branch (one folder per pull request), and the result is commented on the pull request. To run against a preview by hand: `PREVIEW_URL=https://<branch>.wmt-v2.pages.dev npx playwright test` (signed-out screens only, unless `e2e/.auth/session.json` exists).

Paystack (PAY-02): each GitHub environment holds the secret `PAYSTACK_SECRET_KEY` and the variable `VITE_PAYSTACK_PUBLIC_KEY`. Both are **test keys** on staging and, until go-live (B-15), on production. The deploy workflow puts the public key in the build and refuses a live key in a preview; the Workers workflow checks the secret key and gives it to the payments Worker only. To try payments locally, add the staging test public key as `VITE_PAYSTACK_PUBLIC_KEY` in `.env.local`.

Sign-in code lives only in `src/lib/auth` (F-11); `npm run check:auth` fails the build otherwise.

`public/_redirects` sends every path to the app so client-side routes work on refresh.
