# TH-01 local browser evidence

Baseline: main at `1aaf45471e51ae3dc519954ac665bc04f40e50e6`. Anonymous synthetic fixtures and public routes; Chromium at **390, 820, 1440 CSS pixels**. This is not an exhaustive authenticated or admin-role review.

- Flag-off Plain: 134 / 135 exact screenshot matches. Goal editor at 390 had an 11-pixel rounded-border mismatch; repeating **main against itself** on that screen changed 17 pixels, so the renderer is not stable enough to call it an exact pass. We did not set a tolerance. At 820 and 1440 the controlled recheck was exact.
- Flag-on Plain also includes the deliberate Look picker on Settings; it is compared independently from the flag-off shipped state.
- axe: 0 automatic contrast violations across 405 captures. Photos and translucent/gradient backgrounds leave incomplete nodes; inspect them visually and verify WCAG AA before sign-off.
- Browser exercised the four picker choices, Dusk persistence after reload, Auto switching at Fajr on visibility, the address-bar colours, the flag-off hidden row, and independent Sepia Qur’an paper over Dusk app chrome.
- Supplemental pixel sampling of actual text backdrops, after the photo and text-token adjustments: 1,788 text samples, 42 Dawn/Dusk screen-width combinations, no flagged sample. This sampled the seven pictured fixtures only; it does not cover all text, images, or interaction states.
- [Seven side-by-side design comparisons](README.md). [Runbook and reproduction](../VERIFY.md).

In the table, **0** means no axe colour-contrast violation for that look at any tested width; it is not a visual sign-off. Public rows intentionally use Plain in all cases.

| Preview or route | Flag-off changed pixels (390 / 820 / 1440) | Dawn axe | Dusk axe |
| --- | --- | --- | --- |
| `/dev/today` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/goals` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/community` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/quran` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/you` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/family` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/today/close` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/you/settings` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/goals/new` | 11 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/goals/plan` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/today/notifications` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/community/new` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/community/post/sample` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/community/moderation` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/seasons` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/weekly-story` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/learn` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/money` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/money/goals` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/money/budget` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/donations` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/donations/history` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/quran/read?page=604` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/quran/index` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/quran/revision` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/quran/check` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/you/membership?paid` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/you/membership?renewal` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/you/delete` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/admin-payments` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/family/admin` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/you/members` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/you/free-days` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/you/missed-days` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/you/extensions` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/signin` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/not-a-real-looks-route` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/dev/crash` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/about` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/privacy` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/signin/code` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/invite/looks-synthetic` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/verify/looks-synthetic` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/terms` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| `/contact` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |

Remaining: authenticated route-shell matrix, record-specific and full admin-role views, and manual contrast review over photos/glass. Do not treat the screenshot fixtures as proof for untested production route states.

## Signed-in run on the isolated fixture

[GitHub Actions run 49750692965](https://github.com/muheezokunade/wmt-v2/actions/runs/49750692965) covered 31 signed-in scenarios at three widths. The regular browser suite passed **266 tests** (49 skips), but the additional visual gate was red:

- Exact flag-off Plain: **89 of 93**. Close at 820 changed 29 edge pixels; Money at 390 and 1440 changed 11 each (all three had a maximum RGB-channel difference of one). Goals Archive at 390 changed 34 pixels and the same baseline repeated against itself also changed 34. These cases are not exact passes; no threshold was relaxed.
- Certificates: in this signed-in run the locked certificate raised **three Plain axe findings at each width**, and no Dawn/Dusk violations. Plain and main screenshots of Certificates were byte-identical in pixel data. The existing 0.4 opacity in the decorative locked card is outside the new palettes; changing its Plain text treatment would break exact Plain parity. The strict gate remains on, and subsequent runs collect baseline axe findings separately.

[Expanded signed-in run 49753809102](https://github.com/muheezokunade/wmt-v2/actions/runs/49753809102) attempted 42 signed-in scenarios at three widths. Of 126 attempts, 123 reached the intended view and 118 of those matched flag-off Plain exactly. Three Month Review attempts hit the ordinary short-to-canonical URL redirect; the harness now uses the full date directly, retaining the redirect guard. The five flag-off differences were in Goal Edit (24 pixels), Money (11 each on two widths) and Welcome 1 (four each on two widths), all at a maximum channel delta of one. Enabled Plain also captured a 34-pixel Goals Archive difference at 390; the harness now captures a baseline repeat for enabled-only differences too.

No automated Dawn or Dusk contrast violations were reported in completed captures; axe marked many translucent regions incomplete. The same three locked certificate contrast failures appeared in both main and candidate Plain at all widths, and their screenshots remained exact. The strict visual gate is still red. Neither the existing Plain style nor the contrast/pixel pass criteria was changed to get a green result.

[Signed-in run 49757277297](https://github.com/muheezokunade/wmt-v2/actions/runs/49757277297) reached all **126** requested views (42 scenarios at three widths). The regular browser suite passed. The strict additional gate is red:

| Comparison | Result |
| --- | --- |
| Flag-off against main | **124/126 exact.** Money at 390 and 1440 differed by 11 pixels each at the bottom edge of the Month selector (maximum channel delta 1). |
| Money control at 1440 | A fresh main capture differed by the same count and bounding box. Enabled Plain matched main exactly in this capture. |
| Money control at 390 | The single main repeat was exact; both candidate captures differed along the edge. This case is unresolved, not an exact pass. The Money route sources and Plain token stylesheet were identical to the baseline checked here. |
| Enabled Plain (excluding the deliberate Settings row) | Also differed on Close at 820 (29 pixels, reproduced in the main-only control) and Goal Edit at 820 (24 pixels, not reproduced in that single control). |
| Axe and layout | Locked Certificates had the same three findings in main and Plain at each width. No reported contrast violations in Dawn or Dusk; this does not decide translucent-background cases. No horizontal overflow or unexpected page error in the tested views. |

All captured controls on subsequent runs are saved as `*-main-repeat.png`. A matching baseline repeat explains a renderer difference; it does not change the exact-pixel gate or allow the comparison to pass.

Focused local diagnostic: Money and Settings matched flag-off at all three widths. Goal New at 390 differed by 28 edge pixels (maximum channel delta 1); its independent main control matched and the control PNG was retained. The local spot check therefore also kept the strict failure rather than classifying undetected jitter as a pass.

[Signed-in repeat at 656bc12](https://github.com/muheezokunade/wmt-v2/actions/runs/49779613273): regular browser suite 266 passed; all 126 visual cases captured, 122 flag-off cases exact. Goal Review at 820 (56 pixels) and Money at 390 (11 pixels) reproduced exactly in their independent main controls. Goal Edit at 820 (24 pixels) and Archive at 390 (34 pixels) did not reproduce in the single control; preserve them as unresolved. Enabled Plain additionally differed on Money at 1440 and Welcome step 1 at 820. Dawn/Dusk had no reported axe contrast violations; the same locked Certificates violations on Plain remain. Neither the baseline nor the check thresholds were changed.

Shared surfaces (Claude 4 coordination): the new browser check passed at 390, 820 and 1440 in Plain, Dawn and Dusk. It opens Today’s built-in prayers sheet, verifies the opaque sheet and dark scrim only in themed modes, checks automated sheet contrast, checks Escape and restoration of focus, and checks the sky scope on the Qur’an, Learn and Money previews. The focused route comparison passed exact flag-off checks for Today, Learn and Money at all widths; Goal New at 390 remains a strict failure (28 pixels, maximum delta 1).

Reference refinement: Today’s stat, reminder, actions and shortcut cards, the Goals cards, Family panels and You cards now use the shared 14px corner radius only in Dawn/Dusk. Four local previews × three widths: **12/12** exact against main with the flag off, **12/12** exact with the flag on and Plain selected, and no automated axe contrast reports in the two themed palettes. Settings, Auto and shared-surfaces smoke checks also passed. This is a focused check, not a pass of the full signed-in matrix.

Grow skyline and renderer control: the Grow and Qur’an sky now extends below the hero controls; the Dawn Learn/Money overlay and muted ink are tuned separately because their small labels sit lower on the photo. The painted-background diagnostic flagged 32 Dawn Learn/Money text samples with the taller sky alone, and zero after the adjustment across three screens, two themes and three widths. The single-thread, complete-raster browser setting from Claude 4 uses identical rendering options on every baseline and candidate capture, without changing the zero-pixel gate. A focused Goal New/Qur’an/Learn/Money run matched Plain in all 12 cases both flag-off and flag-on; the full signed-in rerun and Archive diagnosis are still open.

[Signed-in run 49805220460](https://github.com/muheezokunade/wmt-v2/actions/runs/49805220460), `f290434`: **126/126 exact** with the flag off and **123/123 exact** with the flag on and Plain chosen (excluding the deliberate Settings row). This includes Goals Archive and Goal Edit. All 266 regular browser tests and both theme smoke checks passed. No reported Dawn/Dusk contrast violations, horizontal overflow or unexpected page errors in the signed-in screenshots. The only failing gate is the existing locked Certificates card: main and candidate have identical screenshots and the same three axe text contrast findings at 390, 820 and 1440 (small labels 1.84:1; heading 2.52:1). The strict gate remains red; changing the existing Plain design is a separate decision.

Today state evidence: the harness now checks that the synthetic first-day plan, overdue reminder, locked day and long family name actually render before capture. Across these four states at all three widths, both Plain comparisons were **12/12 exact**. None of the captures reported horizontal overflow, unexpected page errors, or automated contrast violations. These are synthetic state checks, not coverage of every Today error or loading state.
