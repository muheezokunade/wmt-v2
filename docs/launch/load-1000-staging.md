# A plan: 1,000 made-up members on the hosted staging project

**Not run yet on staging. It runs only on the Reviewer's word on the day, with Muheez's approval of the run, and never against production.**

**What is built (30 Dec):** level A. In Actions, **Load test on staging (level A)**, `dry` first (seed, close, teardown), then `level-a`, which adds the traffic (`scripts/load/staging/traffic.cjs`): each member opens Today, ticks one action and opens Today again, over 10 or 20 minutes, through 15 connections. It replaces `scripts/load/run.cjs` in the table below, which runs only on a throwaway local database. Every pull request that touches it rehearses the whole run on a throwaway database.

## Why staging, when `load-1000.md` already exists

`load-1000.md` and the L-02 runs measured the database work on a 2-vCPU local Postgres. They say what they couldn't measure. This test measures exactly that, and nothing else:
- **Supabase's shared CPU** (Free: shared CPU, 500 MB RAM);
- **the hosted pooler** (Supavisor, transaction mode);
- in level B, **PostgREST and its JWT check**.

The jobs and pages are the same as L-02 phase 2: 1,000 members open Today and tick between 22:30 and 22:59 on the rules' clock, then the 11pm close, then the morning's checks.

## Two levels

| | A: through the hosted pooler (first) | B: through the API, as a phone does (later) |
|---|---|---|
| **What calls the database** | `scripts/load/run.cjs`, as in L-02. It sets `request.jwt.claims` and `role authenticated` in each transaction, against staging's pooler (`:6543`), `LOAD_POOL=15` | k6 over HTTPS to `https://<staging>.supabase.co/rest/v1/rpc/…`, with a short-lived token per made-up member |
| **What it measures that A doesn't** | none | PostgREST, the JWT check, TLS, the network |
| **What it needs from Muheez** | Nothing new. The `staging` environment's existing `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD`, as `staging-fixtures.yml` uses them, and his approval of the run | Also a staging-only token-signing secret, added by Muheez as an environment secret. Builders never see it |

**My suggestion: A first.** B only if A leaves the answer open.

## How it runs

- **One workflow, `load-staging.yml`, started by hand** (`workflow_dispatch`) in the **`staging`** environment, so each run waits for Muheez's approval.
  - `concurrency: load-staging`, so it never runs twice at once.
  - In the daytime only. It refuses to start between 22:00 and 06:00 Lagos, and within 30 minutes of `staging-cleanup` (04:30) or another staging job.
- **The guard, first step:**
  - `PROJECT_REF` must be staging's `vars.SUPABASE_PROJECT_REF` and must not be `hnrqxljywcecfucvtyrh`, as `staging-fixtures.yml` checks.
  - It stops if a Space whose slug starts `load-` already exists, which would mean an earlier run didn't clean up.
- **Everything made up, and tagged with the run's id:**
  - one new Space `load-<run id>`, with its own rules (Lagos, 80%, lock 23:00);
  - 1,000 members in 100 families of 10, emails `load-<n>-<run id>@example.test`;
  - each with a goal of three daily actions and a month of history, as in `load-1000.sql`. That file rolls back; this one commits, in batches of 100.
  - No real member, Space or row is read or changed. The staging Space and its fixtures aren't touched.
- **Nothing is sent:**
  - no push subscriptions and no email addresses that can receive mail (`example.test`);
  - **no saved card and no renewal due:** unlike `load-1000.sql`, the seed makes no subscription with a card. Staging's payments Worker, which claims renewals every minute with Paystack's test keys, so finds nothing of this Space's to claim or charge. Renewal claims stay measured locally (`load-1000.md`).
- **The clock:** the rules' clock (`wmt.test_now`) is set in each session to 22:30 to 23:30 Lagos on a fixed day, as L-02 does. The real scheduled jobs run on the real clock during the day, so they find nothing of this Space's to close.

## What it uses of the Free plan

From `supabase.com/pricing`: 500 MB database, 5 GB egress a month, 50,000 monthly active users, 60 direct connections and 200 through the pooler, 1 GB file storage.

| | Estimate | Limit | How it's kept there |
|---|---|---|---|
| **Database size** | about 100 to 150 MB at its largest. One day of 1,000 members was 22 MB locally, and a month of history is about 250,000 ticks | 500 MB | It reads staging's size first and **stops before seeding if size + 150 MB > 400 MB**. Everything is deleted at the end, and the size is read again |
| **Egress** | A: a few MB of timings. B: about 50 MB (1,000 Today reads of about 8 KB, three times, plus ticks) | 5 GB a month | Logs carry counts and timings only, never rows |
| **Connections** | 15 through the pooler (`LOAD_POOL=15`, as planned for production), plus 1 for the guard | 200 pooler, 60 direct | Never more than 16. The guard stops the run if staging shows more than 50 in use |
| **Monthly active users** | 0. Nobody signs in: A uses no tokens, and B's tokens are signed in the runner, not issued by Auth | 50,000 | No call to Auth's sign-in, so no email and no rate limit is touched |
| **File storage, Realtime, Edge Functions, Cloudflare** | 0 | none | Not used |

## How it cleans up

1. **A last step that always runs** (`if: always()`):
   - deletes the `load-<run id>` Space, which removes its memberships, families, goals, ticks, days, items and notifications through the schema's own `on delete cascade`;
   - deletes the made-up users by their email tag;
   - checks that every count for the tag is 0;
   - prints the database size.
2. **A backstop in `staging-cleanup.yml` (04:30):** one statement that deletes any Space whose slug starts `load-` and that is more than 3 hours old, with its users. So a runner that died mid-run is cleaned the next morning.
3. **What it prints:** only counts, times and sizes. No email, id or row.

## How it stops by itself

- **The workflow:** `timeout-minutes: 45`. The teardown has its own 10 minutes.
- **Every session:** `statement_timeout = 5s` and `lock_timeout = 2s`. One stuck call can't hold staging.
- **The guard, once a minute, during the run:** it stops the run and goes to the teardown if any of these is true:
  - more than 5% of calls fail;
  - Today's 95th percentile is over 5 s for 2 minutes in a row;
  - the database is over 450 MB;
  - more than 50 connections are in use.
- **Seeding** stops after any batch that fails, and goes to the teardown.

## What it reports

The same lines as L-02 phase 2, on #830:
- Today's and the tick's 95th percentile, overall and by five-minute window;
- pool waits;
- how long the close took for 1,000 days, and its slowest call;
- errors, by kind;
- the database size before, at most and after.

**Pass lines:**
- Today and the tick under 1,000 ms at the 95th percentile;
- the close finished within 15 minutes;
- no wrong result;
- 0 rows left for the run's tag.

## What it can't tell us

- **The production machine:** production is Pro, and staging is Free's shared CPU, so staging should be slower. A pass on staging is a pass with room. A fail would need reading before it's called a production problem.
- **Phones' networks, the Workers, sending notices and charging cards.**
- **Dead rows between runs (autovacuum):** locally, with autovacuum on at Postgres's defaults (every minute, a table once a fifth of it is dead rows), it cleared the deleted members within a minute of each teardown. Three runs, 26 Dec: the slowest close call was 19.7 s, 19.8 s and 21.0 s, and the size went 39, 58, 47, then 59 MB, so neither kept climbing. The earlier 4 s was the first run on a database that had never held made-up rows, so the jump was not only dead rows. Production closes every night with the same autovacuum, so it shouldn't build up there either. Staging's own autovacuum settings are not read from here: the run prints them before seeding.

## What I'd build, after your read

- `load-staging.yml` and `scripts/load/staging-seed.sql`, `staging-teardown.sql` and `staging-guard.sql`.
- The line in `staging-cleanup.yml`.
- A dry run first: the seed and teardown alone, with no traffic, to check the cleanup leaves 0 rows.
