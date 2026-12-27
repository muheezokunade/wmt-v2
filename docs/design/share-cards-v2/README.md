# Share cards v2: Strava style (Muheez's pick, 17 Dec 2026)

There are 15 pictures (1080 × 1920). They replace the ivory G-11 cards. Muheez chose this "your photo, personal" direction over a sky-only design and a minimal one.

## The system
- **Photo:** the member's own photo fills the card. The Share sheet offers "Add your photo" (camera or library). It's optional: with no photo, the card uses the app's sky (sunrise `dawn-sunrise`, day `dawn-day`, dusk `sign-in`), as in the pictures. The photo never leaves the phone except in the image the member shares.
- **Scrim:** a dark gradient over the lower 1,560 px: 0% → 50% at 22% → 82% at 48% → 95% at the bottom (`#080a14`). Every word sits on it, so any photo stays readable.
- **Top bar:** at 64 px sides and 84 px top.
  - Left: a pill on 38% black, with the member's initials circle (teal ring), name and "family · belt".
  - Right: `wmt-coloured.svg`, 170 px wide.
  - Community cards (giving, manifesto) show an "All WMT members" pill instead.
- **The stat block:** anchored to the bottom (120 px), with a 44 px gap between parts.
  1. A teal CAPS label: `#2fbf9f`, 32/40, 800, 0.16em.
  2. The big number: 380 px, **800**, -0.06em, tabular. Use 280–300 for words or "₦245k". The unit is 96 px, 700.
  3. The line: 56/66, 700.
  4. A visual for the card: the week's tick circles, the belt journey bar, 30 month dots, 12 month bars, a progress bar, family circles, or the goal list.
  5. A 3-stat row under a 2 px rule: 60 px light numbers, 26 px labels at 78% white.
  6. "One day. One goal. One another.": 28 px, 700.
- **Arabic** is in Amiri Quran (ayah, khatm). **Naira** comes from `manrope-naira.woff2`.
- **Samples:** names, numbers and `[CODE]` in the pictures are samples.

## The rules (Muheez)
- **Worship cards:** humble wording, never shared automatically. "Don't offer me worship share cards" turns them off. No prayer stats anywhere on any card.
- **Giving:** the community total only. **Family:** first names or initials only.

The HTML the pictures were drawn from held ayah text, so it was taken out of the repository (QURAN-TEXT-OUT, 27 Dec); the pictures stay.
