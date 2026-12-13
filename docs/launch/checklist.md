# WMT v2 launch checklist

Audit baseline is main at `eab29a5` on 5 December 2026. Browser checks used synthetic previews where a real member account would otherwise be required. The live launch gates below apply after the staged beta and the remaining review merges.

The separate pre-build review was unavailable in the connected sources. The Tracker’s references and the current App Spec supplied the recorded beta and launch decisions. The final App Spec governs the look and sign-in flow. Dec-44 governs the in-app Qur’an reader. The Tracker and issue #27 record subsequent decisions. [07 App Spec, Part A and C20](https://docs.google.com/document/d/1qhjnXFex5P3T-jKKS4O0rFyQtLpC6JN0oXDRYIMj0CU/edit), [02 Rebuild Prompts, Quality bar and launch checklist](https://docs.google.com/document/d/14UgHY6hjP5zfF2j3Gy87AhzT8VoTGeeF7vBLK40UOO8/edit), [Tracker and Decisions](https://docs.google.com/spreadsheets/d/1zqS9ZXKLctWmAKFEF-4XyDWuJxBvKbpbLjLHySZDjcE/edit), [Review notes and launch changes](https://github.com/muheezokunade/wmt-v2/issues/27).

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
