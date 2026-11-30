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
- Every pull request runs CI (`ci.yml`, parked in `ops/workflows/` for now: type check, lint, tests, build, a 200 KB budget on first-route JavaScript) and gets a Cloudflare Pages preview link.
- Test every change at 390, 820 and 1440 px wide before the task is marked Done.
- Never use real member data or live Paystack keys in staging.

## Deploys

`deploy.yml` (parked in `ops/workflows/` until the GitHub token has the `workflow` scope; see the README there) deploys `main` to production and every pull request to a preview, then comments the preview link on the pull request. It stays off until these repository secrets exist:

1. Create the Cloudflare account (tracker B-13).
2. In Cloudflare: Workers and Pages, Create, Pages, **Direct Upload**, project name `wmt-v2`. Upload any folder once to create it (or let the first workflow run create it).
3. Create an API token with only **Account, Cloudflare Pages, Edit**.
4. In GitHub, Settings, Secrets and variables, Actions, add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
5. Re-run the Deploy workflow on any open pull request. The hello page is then live at `https://wmt-v2.pages.dev`.

`public/_redirects` sends every path to the app so client-side routes work on refresh.
