# TH-01 reviewer checks

The default build must have no Looks picker and remain Plain even when the device has stored Dawn, Dusk or Auto. Leave `VITE_LOOKS` unset for the normal PR preview. Use an isolated local build with `VITE_LOOKS=true` for the other looks. Nothing here requires a migration, staging records, a member account or payment credentials.

## Reproduce the local visual pass

Use three separate local servers (install dependencies in both checkouts):

1. The current `main` checkout: `npm run dev -- --host 127.0.0.1 --port 5174 --strictPort`.
2. This PR with the feature available: `VITE_LOOKS=true npm run dev -- --host 127.0.0.1 --port 5173 --strictPort`.
3. This PR with the flag off: `VITE_LOOKS=false npm run dev -- --host 127.0.0.1 --port 5175 --strictPort`.

Install Playwright Chromium locally, then run `node scripts/looks/check.mjs` from the PR checkout. The harness restricts navigation to the three loopback origins, uses anonymous synthetic preview routes, checks the stored choice across reloads and captures all three looks at 390, 820 and 1440. It records pixel counts against main, axe contrast violations **and incomplete nodes**, plus page errors and sideways scrolling, under `test-results/looks/`. An installed local Chromium can be selected using `LOOKS_CHROMIUM`. Target a specific scenario with `LOOKS_ROUTE_FILTER`, e.g. `'^(settings|today)$'`.

Compare Plain with the flag off everywhere. With the flag on, Plain should still match outside Settings; the four-choice picker is a deliberate difference inside Settings. Axe cannot determine contrast over some photos, gradients and translucency; an empty violations list is not a claim that all manual contrast checks passed.

The supplemental `node scripts/looks/sample-contrast.mjs` run samples actual painted backgrounds for text on the seven pictured local fixture screens. It catches issues axe cannot assess on photos or gradients; treat it as a diagnostic, not an accessibility certificate.

The preview harness is not a substitute for checking authenticated routes without a preview fixture or checking the production route shell. Keep the PR draft until the sitewide matrix and the seven visual comparisons have been reviewed. The public website and legal pages stay Plain in all cases; the app's route errors and not-found screen are in scope. The Qur’an reading modes must remain independent; check the frame separately from the reading surface.

For the optional signed-in matrix, prepare only the synthetic local fixture using the setup already
documented in `.github/workflows/e2e-local.yml`. Point all three hosts to **the same isolated local
Supabase** before starting them. Run with `LOOKS_AUTHENTICATED=1`, the loopback
`LOOKS_LOCAL_SUPABASE_URL`, and optionally `LOOKS_ROUTE_FILTER='^member-'`. The runner refuses a
session that was not issued by local Supabase to the existing `@example.test` fixture. It reads that
fixture session in memory and never copies it into screenshots or reports. The default matrix needs no
auth setup. Dynamic detail routes not seeded by the default fixture and full admin-role views still
require their own isolated synthetic records.

PRs touching TH-01 run the signed-in matrix in the e2e run's own "Pictures" job, on a local Supabase of its own, using the same synthetic session. The AP-04 guard, normal browser suite, and deployment workflow are unchanged. The authenticated report and screenshots appear in the e2e-local artifact.
