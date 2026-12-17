# Share cards v2 (17 Dec 2026)

Muheez asked for every share card to be redesigned. These 15 pictures (1080 × 1920) are the design to build. They replace the ivory G-11 look, and the decision of 12 Dec ("ivory for every card") is superseded.

## The system

- **Sky:** the card is the app's own sky, full bleed, with the mosque skyline at the bottom. There are three skies, from `public/img/theme/` and `public/img/sign-in-*.webp`:
  - **sunrise** (`dawn-sunrise-2x.webp`): beginnings. Belt, ayah, 2027 goals, invite, khatm.
  - **day** (`dawn-day-2x.webp`): results. Perfect day, month, season, goal achieved, family week.
  - **dusk** (`sign-in-2x.webp`): looking back. Streak, Wrapped, your week, WMT's giving, manifesto.
- **Logo:** top left at 88 × 104 px, 210 px wide. Use `wmt-coloured-on-light.svg` on sunrise and day, and `wmt-coloured.svg` on dusk.
- **Content** starts at 340 px from the top (320 for the list cards), with 88 px side margins and a 40 px gap. Nothing may sit on the skyline: the content must end above about 1,300 px.
  1. A 96 × 8 px rule. It is the label colour, or the meaning colour: the belt's colour, or the pillar colour for goals.
  2. A CAPS label: 30/38, 800, 0.14em.
  3. The hero: 300 px, weight 300, -0.05em, tabular figures. The unit is 84 px, weight 400. Drop the hero to 220–240 px when the unit is long ("of 330 days").
  4. The line: 62/74, 700.
  5. The sub: 38/50, 500.
- **Colours:**

  | Sky | Ink | Label | Sub |
  | --- | --- | --- | --- |
  | sunrise | `#171a20` | `#8a3a12` | `#3d4146` |
  | day | `#10223a` | `#0b2f5c` | `#26364d` |
  | dusk | `#ffffff` | `#f6a95c` | white at 80% |

- **Footer:** sits in the dark ground band, white, 76 px from the bottom. "One day. One goal. One another." is 32 px, 700. "We Move Tomorrow" is 26 px, 500, at 78%.
- **Arabic** is in Amiri Quran: the ayah card and khatm.
- **Naira:** the ₦ comes from `manrope-naira.woff2` (unicode-range U+20A6).
- **Samples:** names, numbers and the invite `[CODE]` in the pictures are samples. Real values come from the member's data.

`reference-markup.py` is the HTML the pictures were drawn from, so exact sizes and colours can be lifted from it. The canvas version is on Muheez's design canvas, "WMT share cards, redesigned".
