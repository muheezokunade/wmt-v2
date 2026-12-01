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
- Every pull request runs CI (`.github/workflows/ci.yml`: type check, lint, tests, build, a 200 KB budget on first-route JavaScript) and gets a Cloudflare Pages preview link.
- Test every change at 390, 820 and 1440 px wide before the task is marked Done.
- Never use real member data or live Paystack keys in staging.

## Deploys

`.github/workflows/deploy.yml` deploys `main` to production and every pull request to a preview, then comments the preview link on the pull request. It needs:

- `CLOUDFLARE_API_TOKEN`: a repository **secret** (Pages Edit and Workers Scripts Edit, this account only).
- `CLOUDFLARE_ACCOUNT_ID`: a repository **variable** (not secret).

Both were added on 30 Nov (see the accounts handover doc). The first run creates the Pages project `wmt-v2`; the app is then at `https://wmt-v2.pages.dev` and each pull request at `https://<branch>.wmt-v2.pages.dev`.

`public/_redirects` sends every path to the app so client-side routes work on refresh.
