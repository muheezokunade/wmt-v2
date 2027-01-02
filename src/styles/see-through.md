# SEE-THROUGH: what was measured (29 Dec 2026)

What `see-through.test.ts` lists, and why. Measured in a browser on #1035 with main (#1056) merged in, on made-up data, in
Dusk and Dawn at 390 (laptop-only things at 1280), scrolled so there are words behind. Each overlay is shot over the real
page, then over plain black and plain white with its own words hidden.

- **Comes through:** the share of the page behind that reaches the eye, from the browser's own pixels, every layer and blur
  included.
- **Weakest words:** the lowest contrast of its words over the real page behind. 4.5:1 is the line, 3:1 for large text.
  Words in disabled controls are listed but not counted (WCAG 1.4.3).

| Worst first | Comes through, Dusk / Dawn | Weakest words, Dusk / Dawn | |
|---|---|---|---|
| Phone menu on the website, before #1056 | 89% / 13% | 1.0 / 11.6 ("Join WMT 2027") | failure, fixed by #1056 (MENU-SOLID); the test checks it |
| Admin menu, 1280 (`AppShell .adminNav`) | 91% / 14% of the page's own colour | 8.5 / 5.1 | its own column: nothing scrolls under it |
| Payments' member pane, 1280 (`Payments .member`) | 94% / 14% | 10.3 / 6.2 | its own column |
| Members and Missed days detail, 1280 (`Admin .split .detail`) | 93% / 11% | 8.5 / 5.1 | its own column. Its disabled "Change" and "Pair" are 4.3 / 2.7 |
| Tab bar (`AppShell .nav`) | 14% / 6% | 9.7 / 4.9 | readable |
| Left menu, 1280 (`AppShell .rail`) | 14% / 6% | 17.4 / 14.5 | readable |
| Welcome's last step (`Welcome .read`, blurred 10px) | 9% / 4% (14 / 6 at most) | 9.9 / 4.95 | readable |
| Goal editor's bar (`Goals .saveBar`) | 6% / 3% (14 / 6 at most) | 17.4 / 15.6 | readable |
| Adhkaar's counting bar (`Adhkaar .foot`, 2 January) | only its top 18px fades; 0% below | on the solid part | readable: Back and Skip start 40px down or more (390 by 844 and by 640), and the round button is solid itself |
| Setting a goal, its bar (`GoalSteps .foot`, 2 January) | only its top 14px fades; 0% below | on the solid part | readable: its words and button start 16px down |
| The saved goal's sky (`GoalSteps .done::before`) | under the page, not over it | none of its own | nothing is behind it but the page's own colour |
| A product's picture, from 820px (`Store .bigPicture`) | not measured | none of its own | a picture; the product's text is in the next column |
| Scrims under the shared Sheet, the tick sheet and the belt sheet (`.backdrop`) | dim the page on purpose | none of their own | the sheets over them are solid: 0.1%, words 12.0 / 8.1 |

**Solid (0% comes through):**
- the shared Sheet (tick, belt, Clear), the video player;
- the family write bar, a post's reply bar, Welcome's next bar;
- the Store header, the week story;
- the admin settings bar, the New post bar;
- the coach's panel (#1016), measured on 31 December at 390 and 1280: `CoachPanel .over` is only the scrim round it.

**Close my day's bar** is in the page, not over it, in Dawn and Dusk.

**Read from their CSS, not opened:**
- **the Quran sheet:** a solid layer under it in both looks;
- **the update bar and the skip link:** their own solid colours.

**How to add one:** something new over a page must be painted solid in both looks. If it can't be, measure it the same way
(`see-through/measure.mjs` on `c4-pictures`), add a line here and to the list in the test, and say what was measured.
