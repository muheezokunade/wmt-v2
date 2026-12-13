# WMT v2 launch checklist

Audit baseline is main at `eab29a5` on 5 December 2026. Browser checks used synthetic previews where a real member account would otherwise be required. The live launch gates below apply after the staged beta and the remaining review merges.

The separate pre-build review was unavailable in the connected sources. The Tracker’s references and the current App Spec supplied the recorded beta and launch decisions. The final App Spec governs the look and sign-in flow. Dec-44 governs the in-app Qur’an reader. The Tracker and issue #27 record subsequent decisions. [07 App Spec, Part A and C20](https://docs.google.com/document/d/1qhjnXFex5P3T-jKKS4O0rFyQtLpC6JN0oXDRYIMj0CU/edit), [02 Rebuild Prompts, Quality bar and launch checklist](https://docs.google.com/document/d/14UgHY6hjP5zfF2j3Gy87AhzT8VoTGeeF7vBLK40UOO8/edit), [Tracker and Decisions](https://docs.google.com/spreadsheets/d/1zqS9ZXKLctWmAKFEF-4XyDWuJxBvKbpbLjLHySZDjcE/edit), [Review notes and launch changes](https://github.com/muheezokunade/wmt-v2/issues/27).


## L-01 evidence register — 13 December 2026

Source: [02 Rebuild Prompts, Quality bar and launch checklist](https://docs.google.com/document/d/14UgHY6hjP5zfF2j3Gy87AhzT8VoTGeeF7vBLK40UOO8/edit), read directly on 12 December. The document says it is reference-only after 30 November; where it conflicts, [07 App Spec](https://docs.google.com/document/d/1qhjnXFex5P3T-jKKS4O0rFyQtLpC6JN0oXDRYIMj0CU/edit) and the [Tracker / Decisions](https://docs.google.com/spreadsheets/d/1zqS9ZXKLctWmAKFEF-4XyDWuJxBvKbpbLjLHySZDjcE/edit) govern. All seven original launch gates are mapped below. Evidence is scoped to the recorded commit or preview, not a production verification. An open PR, task, specification or a partial baseline is not a pass. Keep each launch gate unchecked until its remaining evidence is recorded and the Reviewer accepts the launch head.

### Evidence added on 13 December

| Area | Verified | Still open |
| --- | --- | --- |
| Public pages | [G-14 preview audit](https://github.com/muheezokunade/wmt-v2/actions/runs/49078544333/job/150969195303) at d6a7d24 scored 100 for home with 23 ms blocking time. [Public Playwright results](https://github.com/muheezokunade/wmt-v2/pull/302#issuecomment-7668339225) cover 33 browser and six SEO checks. | The [earlier staging median](https://github.com/muheezokunade/wmt-v2/pull/302#issuecomment-7667715240) was 74. Require a fresh median of at least 90 from three staging-test runs after merge and verify signed-in journeys separately. |
| QA-01 | [Screenshot publication](https://github.com/muheezokunade/wmt-v2/pull/253) merged. [Example screenshots](https://github.com/muheezokunade/wmt-v2/tree/e2e-screens/pr-253) cover 390, 820 and 1440 px. | Match the folder README commit to the launch candidate and review every required layout. Missing screenshots during setup failures remain gaps. |
| D-05 | The [staging rollback](https://github.com/muheezokunade/wmt-v2/actions/runs/49030580060/job/150813341943) debited 100 and 50 coins exactly once and left the buddy balance unchanged. | Verify each outcome and the updated balance in the signed-in app. |
| Sign-in | [F-12](https://github.com/muheezokunade/wmt-v2/pull/303) supports an approved staging allowance. The default remains 100 emails/hour. | Muheez must decide provider capacity under F-06. Verify actual inbox delivery separately from request acceptance. |

### Original launch checklist (seven gates)

| Launch gate from the prompts | Evidence and remaining action |
| --- | --- |
| All pages pass responsive checks at three sizes | **Partial — needs evidence.** [#240 green e2e, 390/820/1440](https://github.com/muheezokunade/wmt-v2/actions/runs/49026890821/job/150801878290), [screenshot artifact](https://github.com/muheezokunade/wmt-v2/actions/runs/49026890821/artifacts/16638644098), [QA-01 seven added screens #247](https://github.com/muheezokunade/wmt-v2/pull/247), [expanded artifact](https://github.com/muheezokunade/wmt-v2/actions/runs/49027902155/artifacts/16639688444). Final manual visual review needed; prompt widths 360/768/1280 are not identical to CI widths. |
| Lighthouse mobile: Performance 85+, Accessibility 95+ | **Partial — needs evidence for all launch pages.** [#240 mobile preview audit](https://github.com/muheezokunade/wmt-v2/actions/runs/49026890821/job/150801878081): home 98, about 100, how it works 99, rules 100, join 100; accessibility 100 for all five. G-14 uses the stronger 90+ public performance target. [Sign-in timing run](https://github.com/muheezokunade/wmt-v2/actions/runs/47550380927) and [Today #106](https://github.com/muheezokunade/wmt-v2/issues/106); final launch-head signed-in and public audit still needed. |
| Rules, prices and deadlines match the covenant | **Partial — needs evidence.** [Space rules and settings](../spaces/wmt-settings.md), [D-06 pardon proof #241](https://github.com/muheezokunade/wmt-v2/pull/241), [D-06 leave carry staging proof](https://github.com/muheezokunade/wmt-v2/actions/runs/49027776927/job/150804286249), [D-05 missed-day staging SQL proof](https://github.com/muheezokunade/wmt-v2/actions/runs/49028631201/job/150807077796) (app end-to-end still open). Full copy-to-covenant comparison across public pages, onboarding, Today, missed days, membership and grace still needed; separate monthly fee and charity amount. |
| Existing members' goals, tasks, history, coins, belts and money data migrated and spot-checked for five members | **Needs evidence.** [Tracker MG-03 and migration tasks](https://docs.google.com/spreadsheets/d/1zqS9ZXKLctWmAKFEF-4XyDWuJxBvKbpbLjLHySZDjcE/edit), [migration switch runbook](../runbooks/migration-switch.md), [migration map #68](https://github.com/muheezokunade/wmt-v2/pull/68). Obtain authorised, redacted five-member reconciliation in the permitted environment, covering every named data category. No live migration authorised by this document. |
| Privacy, terms and 404 pages live | **Partial — needs evidence.** [Baseline browser audit](https://github.com/muheezokunade/wmt-v2/actions/runs/47416536916/job/145334672921) showed public pages and fallback. [#240 e2e](https://github.com/muheezokunade/wmt-v2/actions/runs/49026890821/job/150801878290). Final canonical public host and signed-in route checks at launch; do not treat staging as live. |
| WhatsApp sign-in and reminders tested on three Nigerian networks | **Needs evidence.** App Spec C20 supersedes the old sign-in method: email code or Google, not WhatsApp authentication. [Email delivery runbook](../runbooks/email-delivery-test.md), [D-08 notification proof #230](https://github.com/muheezokunade/wmt-v2/pull/230), [Reviewer tracker](https://github.com/muheezokunade/wmt-v2/issues/27). Record approved test participants/devices, three networks, email-code and Google sign-in, WhatsApp join link, reminders and actual installed-app delivery. No unsolicited sends or real-member test here. |
| Old routes redirect to new ones (/dashboard → /today, /checklist → /today, /finance/* → /grow/money, /more → /you) | **Partial — needs evidence on final launch head.** [Legacy member links e2e](../../e2e/legacy-member-links.spec.ts), [legacy sign-in links e2e](../../e2e/legacy-signin-links.spec.ts), [#240 green run](https://github.com/muheezokunade/wmt-v2/actions/runs/49026890821/job/150801878290), [original #101](https://github.com/muheezokunade/wmt-v2/issues/101), [#102](https://github.com/muheezokunade/wmt-v2/issues/102). Verify actual redirects for signed-in and signed-out visitors, including deep links and the canonical host after authorised cutover. |

### Supporting quality-bar evidence (accessibility, devices, copy, performance and security)

| Requirement | Evidence / outstanding verification |
| --- | --- |
| Loading skeleton within 100 ms; instant cached shell; never blank | **Needs evidence:** [baseline audit](https://github.com/muheezokunade/wmt-v2/actions/runs/47416536916/job/145334672921) is not a timed skeleton test; verify cold and warm every launch journey. |
| Empty state: short line and one action | **Needs evidence:** final journey review with empty fixtures. |
| Friendly error, Retry and error logged | **Needs evidence:** final synthetic error states and redacted Sentry event; [UI audit](../ui-audit-2026-12-06.md). |
| Offline banner, cached read-only data, queued ticks sync | **Needs evidence:** [tick tests](../../src/lib/ticks.test.ts), [website e2e](../../e2e/website.spec.ts); test physical phone offline/reconnect, cached Today and durable sync. |
| FCP <1.5 s and interactive <2.5 s on throttled mid-range Android/3G | **Partial — needs evidence:** [#103](https://github.com/muheezokunade/wmt-v2/issues/103), [#104](https://github.com/muheezokunade/wmt-v2/issues/104), [#106](https://github.com/muheezokunade/wmt-v2/issues/106); [#240 audit](https://github.com/muheezokunade/wmt-v2/actions/runs/49026890821/job/150801878081) proves score and TBT, not both timing limits. |
| Route splitting; main JS under 200 KB gzip | **Partial — needs final head evidence:** [#240](https://github.com/muheezokunade/wmt-v2/pull/240), [baseline build budget](https://github.com/muheezokunade/wmt-v2/actions/runs/47424869245). |
| TanStack Query cache; no duplicate requests | **Needs evidence:** network trace on final signed-in journeys, including coin balance. |
| Lists paginate at 20; images lazy-load and resize server-side | **Partial — needs evidence:** [#240 homepage lazy loading](https://github.com/muheezokunade/wmt-v2/pull/240); verify list pagination and image resize across media journeys. |
| No text below 12 px; body 16 px | **Needs evidence:** [UI audit](../ui-audit-2026-12-06.md), compare actual computed sizes and any superseding App Spec typography. |
| Touch targets at least 44 px | **Needs evidence:** [UI audit](../ui-audit-2026-12-06.md); final physical touch and target-size inspection. |
| Semantic buttons, links and labeled inputs | **Partial — needs evidence:** [baseline axe scan](https://github.com/muheezokunade/wmt-v2/actions/runs/47416536916/job/145334672921), [Today names #100](https://github.com/muheezokunade/wmt-v2/issues/100). |
| Visible focus, keyboard navigation, screen-reader icon labels, reduced motion | **Needs evidence:** full manual keyboard and screen-reader pass; [#240 mobile motion changes](https://github.com/muheezokunade/wmt-v2/pull/240) do not prove all screens. |
| WCAG 2.2 AA incl. contrast and 320 px reflow | **Partial — needs evidence:** [baseline audit](https://github.com/muheezokunade/wmt-v2/actions/runs/47416536916/job/145334672921), [join contrast #105](https://github.com/muheezokunade/wmt-v2/issues/105). Public Lighthouse accessibility 100 is not a WCAG conformance claim. |
| Phone, tablet, laptop screenshots; no sideways scroll, clipped text, wrapped header; primary action visible | **Partial — needs evidence:** [#240 screenshots](https://github.com/muheezokunade/wmt-v2/actions/runs/49026890821/artifacts/16638644098), [#247 expanded screenshots](https://github.com/muheezokunade/wmt-v2/actions/runs/49027902155/artifacts/16639688444); visually inspect all layouts, including original 360/768/1280 sizes or reviewer-approved equivalents. |
| Tablet/laptop multi-column layouts where specified | **Needs evidence:** final visual compare with [design canvas](../design/canvas/README.md) and App Spec; screenshots alone do not prove approval. |
| Privacy and terms trailing-slash/non-slash; helpful 404 links; About and Contact | **Partial — needs evidence:** [public e2e](../../e2e/public.spec.ts), [website e2e](../../e2e/website.spec.ts), [baseline audit](https://github.com/muheezokunade/wmt-v2/actions/runs/47416536916/job/145334672921). Verify content, links and both route forms. |
| /signup, /login, /forgot-password redirect to /signin; signed-in auth routes redirect to /today | **Partial — needs evidence:** [legacy sign-in e2e](../../e2e/legacy-signin-links.spec.ts), [#240 green run](https://github.com/muheezokunade/wmt-v2/actions/runs/49026890821/job/150801878290). Recheck final host/session combinations. |
| Public copy, price, CTA, no shaming, no personal number examples | **Needs evidence:** [App Spec](https://docs.google.com/document/d/1qhjnXFex5P3T-jKKS4O0rFyQtLpC6JN0oXDRYIMj0CU/edit), [website e2e](../../e2e/website.spec.ts). Human copy approval remains required. |
| RLS all tables; only own/family permitted rows | **Partial — needs evidence:** [baseline migration check](https://github.com/muheezokunade/wmt-v2/actions/runs/47424869109), [database tests](../../supabase/tests/database); rerun final head and two-account staging isolation. |
| Private voice notes/receipts via signed URLs | **Needs evidence:** final synthetic two-account access test and signed-link expiry; [production checklist](../production-checklist.md). |
| Admin routes enforce role server-side | **Needs evidence:** final synthetic member/admin negative and positive access checks; [database tests](../../supabase/tests/database). |
| Search readiness (subsequent G-14 decision) | **Partial — needs evidence:** [#239 canonical robots/sitemap and staging noindex](https://github.com/muheezokunade/wmt-v2/pull/239), [corrected preview e2e](https://github.com/muheezokunade/wmt-v2/actions/runs/49027692162/job/150804534767). Verify final production indexability only at authorised launch; staging noindex is intentional. |

### Capacity and end-to-end launch gate (Reviewer, 22:55 Lagos)

**Needs evidence:** [L-02 and stricter Done decision](https://github.com/muheezokunade/wmt-v2/issues/27#issuecomment-7660530148). The [L-02 plan](https://github.com/muheezokunade/wmt-v2/pull/309) requires separate approval for an isolated environment and spend ceiling. Do not run load against shared staging or paid environments. A future approved test with 1,000 synthetic members must demonstrate Today and tick p95 under 1 s, 23:00 lock completion within 15 minutes, notifications and renewal batch, with no real-member changes. Record CPU/connections, compute recommendation, email throughput, rate limits, monitoring, backup/PITR and owner approval of any cost. SQL proofs remain evidence, not acceptance of actual app or Worker journeys. No test was run as part of this document.

### Evidence maintenance

The Reviewer should add the final launch commit SHA, run/artifact links, device/OS/network (where relevant), date and pass/fail to the corresponding row; only then tick the gate. Preserve the original 5 December baseline below for comparison. No production actions, device tests, data migrations or release approval are implied by this docs-only change.

## Layout and accessibility

The scan covered 24 public and synthetic preview routes at each of the three widths. All 72 runs fit the viewport. A second browser pass with ordinary service-worker registration loaded all 24 routes at 390 px without a console error. Seven representative routes also fit at 320 px. [Baseline preview browser checks](https://github.com/muheezokunade/wmt-v2/actions/runs/47416536916/job/145334672921). Axe-core 4.14.1 reported one WCAG rule failure across the scan, affecting two Today controls at all three widths. The audit checked the WCAG 2.0, 2.1 and 2.2 A/AA tags. [Today accessible names #100](https://github.com/muheezokunade/wmt-v2/issues/100).

The join form’s 13 px field-help links measured between 2.50:1 and 2.64:1 against their rendered backgrounds at 820 px. The required contrast is 4.5:1. [Join field-help contrast #105](https://github.com/muheezokunade/wmt-v2/issues/105).

- [ ] Check each launch journey at 390, 820 and 1440 px. Keep controls and text visible, check for horizontal scrolling and console errors, and use the larger layouts where the canvas does. Verify touch controls and focus at 390 px on iPhone.
- [ ] Check WCAG 2.2 AA with axe, keyboard navigation, visible focus and a screen reader. Include 320 CSS px reflow, reduced motion, accessible names, text contrast, and 44 px controls per Part A. [WCAG 2.2](https://www.w3.org/TR/WCAG22/), [App Spec Part A](https://docs.google.com/document/d/1qhjnXFex5P3T-jKKS4O0rFyQtLpC6JN0oXDRYIMj0CU/edit).
- [ ] Review loading, empty, offline and error states for each journey, including a cached Today screen and ticks that sync after reconnecting. Run the beta on representative phones before launch.

## Copy and public routes

- [x] Public home pricing says 10 days free from the first check-in and ₦5,000 monthly thereafter. Today, membership and the covenant distinguish that fee from the charity pledge. [App Spec C5, C19 and C20](https://docs.google.com/document/d/1qhjnXFex5P3T-jKKS4O0rFyQtLpC6JN0oXDRYIMj0CU/edit).
- [ ] Walk through join, sign-in and the welcome steps for their supported empty, error and confirmation states. Confirm the launch WhatsApp link, reminders and delivery from three Nigerian networks with test participants. C20 calls for email codes and Google sign-in.
- [ ] **Sign-in capacity at $0 (F-06, #27 Reviewer 13 Dec).** Email codes alone can't carry 1,000 sign-ins in an hour on the free plan. Resend Free sends 100 emails a day, and `supabase/auth.json` caps sign-in emails at 100 an hour. So **Continue with Google is the main way in**: it sends no email. Email codes are the fallback. When email can't go, or a send fails, the sign-in screen says to continue with Google or wait. The beta note tells members to use Google first. A paid email plan is an option only if money becomes available.
- [x] Privacy, Terms, contact and the fallback 404 rendered in the public build at all three widths.
- [ ] Restore the old member and sign-in entry points. The tested aliases showed the 404 page. [Member links #101](https://github.com/muheezokunade/wmt-v2/issues/101), [Sign-in links #102](https://github.com/muheezokunade/wmt-v2/issues/102).

## Performance

Lighthouse 13.7.0 ran against the local production-mode build with a cold browser and mobile simulated throttling at 150 ms RTT, 1.6 Mbps and 4× CPU slowdown. [Lighthouse mobile settings](https://github.com/GoogleChrome/lighthouse/blob/main/docs/throttling.md).

| Route | Performance | Accessibility | First contentful paint | Time to interactive |
| --- | ---: | ---: | ---: | ---: |
| Public home, two runs | 98–99 | 100 | 1.56–1.76 s | 2.86–2.99 s |
| Sign-in, two runs | 79–98 | 100 | 1.54 s | 2.36–2.61 s |
| Synthetic Today preview, two runs | 94–96 | 98 | 0.78–1.11 s | 2.79 s |

- [x] First-route JavaScript stayed under the 200 KB gzip budget. The baseline build was 112.2 KB gzip. [Main build and bundle budget](https://github.com/muheezokunade/wmt-v2/actions/runs/47424869245).
- [ ] Bring the public home’s first paint below 1.5 s and time to interactive below 2.5 s. Both runs cleared its Lighthouse performance threshold of 90. [Homepage timing #103](https://github.com/muheezokunade/wmt-v2/issues/103).
- [x] Mobile sign-in met the paint and performance targets in two cold builds on the same GitHub runner. The baseline at `0aaeff9` scored 100 for performance and accessibility on both runs, painted at 0.75–0.76 s, became interactive at 2.15–2.16 s, and recorded 34–36 ms of total blocking time. The runner used Lighthouse 13.7.0 with mobile simulated throttling. [Timing run](https://github.com/muheezokunade/wmt-v2/actions/runs/47550380927), [Sign-in performance #104](https://github.com/muheezokunade/wmt-v2/issues/104).
- [ ] Verify signed-in Today against the interactive target using the beta fixture. [Today performance #106](https://github.com/muheezokunade/wmt-v2/issues/106).
- [ ] Spot-check cache reuse, route-level loading, media sizes and pagination on the longer journeys with the beta fixture. Review network and rendering performance on a physical mid-range phone.

## Data and launch gates

- [x] Database migrations and Space isolation checks passed for the baseline. The permissions review still needs the final launch head and a two-account staging pass. [Database migrations](https://github.com/muheezokunade/wmt-v2/actions/runs/47424869109).
- [ ] MG-03 is open in the Tracker. Collect two weeks of daily-loop beta evidence from the selected Buddy Families and confirm there are no blocking bugs. Review the approved migration spot-check evidence for five members in the permitted environment. [Tracker](https://docs.google.com/spreadsheets/d/1zqS9ZXKLctWmAKFEF-4XyDWuJxBvKbpbLjLHySZDjcE/edit).
- [ ] Verify private voice-note and receipt access and owner/admin routes using two synthetic accounts before the cutover. Confirm the staged Paystack refund updates membership and shows in the audit log once A-03 is deployed.
- [ ] Confirm the authorised launch setup can serve all 114 surahs and verify the language, tafsir and attribution flows. Quran Foundation pre-live covers Al-Fatihah and Al-Baqarah. G-15’s fixture and iPhone checks passed before deployment. [G-15 browser checks](https://github.com/muheezokunade/wmt-v2/actions/runs/47486474100/job/145569526568), [Quran Foundation pre-live limits](https://api-docs.quran.foundation/docs/quickstart/).
