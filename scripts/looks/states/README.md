# TH-01 states and browsers

Checks for what `check.mjs` and `second-half.mjs` don't reach. Everything runs on loopback addresses with made-up data: no staging, no production, no real member, no key.

| Script | What it proves |
| --- | --- |
| `run.mjs` | The states in `states.mjs` (recordings, photos, recitation, cancelling, recap, long text, offline). Plain is identical to main, pixel for pixel. Dawn and Dusk have no axe or painted contrast failure, no page error, and are no wider than main. |
| `admin.mjs` | Every admin page while signed in, as an owner and as an admin. Needs a local Supabase, so it runs in CI (`th01-states.yml`). |
| `webkit.mjs` | Every route and state in Safari's engine beside Chromium: photo, frosted glass, bar colour, bottom nav, height, contrast. |
| `auto.mjs` | Auto on a production build: the switch at Fajr and Maghrib, the 400 ms fade, Reduce motion, and the first frame painted after a reload. |
| `a11y.mjs` | Forced colours, text at 200% at 390 px, and focus rings. Says which problems main has too. |

The screens are the real ones. The harness stands in for what they talk to: an address nothing listens on (answered inside the browser), a microphone that is a steady tone, and a sound that stays at 12 seconds. So nothing here proves a real microphone, a real speaker, a real iPhone or Windows itself.

## Run it

```bash
git worktree add ../wmt-main origin/main && (cd ../wmt-main && npm ci)
scripts/looks/states/serve.sh ../wmt-main          # leave it running: main, looks on, looks off
node scripts/looks/states/run.mjs                  # LOOKS_WIDTHS=390 and LOOKS_ROUTE_FILTER='^voice' narrow it
```

In CI, `th01-states.yml` runs on a pull request that changes the looks, these scripts or their previews. It doesn't run for a change to one screen's own `.module.css`: run `run.mjs` by hand for those. The three Safari jobs take about 30 minutes each.

`auto.mjs` also needs the build its first lines describe. Captures and tables go to `test-results/looks-states`.
