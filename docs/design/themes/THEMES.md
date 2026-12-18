# TH-01: Looks — Dusk, Dawn, Plain and Auto

This is the build spec. The pictures in `screens/` are the target. Muheez decided this on 15 Dec 2026.

## What members get

You → Settings → **Look** shows four choices:

| Choice | What it is |
| --- | --- |
| **Plain** | The app exactly as it is today: white, nothing changed. |
| **Dawn** | The light look: sky photo, warm cream page, frosted white cards. |
| **Dusk** | The dark look: dusk photo, deep purple page, dark glass cards. |
| **Auto** | Dawn from Fajr, Dusk from Maghrib. Auto never shows Plain. **Where a member starts** until they choose (Muheez, for go-live). |

- Each option shows a small preview swatch: the sky, plus one card.
- The choice is saved **on the device** (`localStorage` key `wmt.look`).
  - No database change and no migration.
- A build flag `VITE_LOOKS` turns the whole feature on.
  - When it is off, or missing, the Settings row is hidden and the app is always Plain.
  - Previews and production are built with it **on** (`deploy.yml`). Turning it off again: docs/runbooks/go-live.md.

## How it is built

1. **One attribute decides the look.** Set `<html data-look="plain|dawn|dusk">`.
   - Auto is not a look; it picks dawn or dusk and sets the attribute.
2. **Colours live only in tokens.**
   - `src/styles/tokens.css` stays as it is, and is the Plain look.
   - Add `src/styles/looks.css` with `[data-look="dawn"] { … }` and `[data-look="dusk"] { … }` blocks. They override the same variables, plus the new ones listed below.
   - Components keep using variables. **No new hex colours in `.tsx` files.** Add a variable if one is missing.
3. **Plain must not change at all.**
   - The browser screenshots of every route in Plain must match `main` pixel for pixel, at 390, 820 and 1440.
   - Put that check in the PR.
4. **No flash on load.** A small inline script in `index.html` reads `wmt.look` and sets `data-look` before first paint, Auto included. For Auto it uses the times cached from the last prayer-times fetch; with no cache, it uses 06:00 and 18:30.
5. **Auto rules**, using the prayer times from `src/lib/prayer.ts` and the member's own time zone:
   - From Fajr until Maghrib: dawn. From Maghrib until the next Fajr: dusk.
   - Re-check every minute while the app is open, and on `visibilitychange`.
   - When the look changes, fade it over 400 ms. With `prefers-reduced-motion`, switch instantly.
   - If prayer times fail to load, use 06:00 and 18:30. Never throw.
6. **The bar colour follows the look.** Update `<meta name="theme-color">`:
   - Plain #ffffff, Dawn #f6f1e8, Dusk #141118.

## Hero photo

The hero photo sits at the top of the hero areas (Today, Goals, Grow, You, Family, Close your day, the Community header).

- **Full-bleed:** `background-position: center 78%` and `cover`.
- **Fade:** over the photo, a gradient that fades into the page colour at the bottom.

| Look | Photo | Fade (top → bottom) |
| --- | --- | --- |
| Dusk | `/img/sign-in-2x.webp` (1x for small screens) | rgba(20,17,24,.62) 0%, rgba(20,17,24,.10) 46%, rgba(20,17,24,.55) 78%, #141118 100% |
| Dawn | `/img/theme/dawn-sunrise-2x.webp` (1x too) | rgba(246,241,232,.55) 0%, rgba(246,241,232,.05) 40%, rgba(246,241,232,0) 82%, #f6f1e8 100% |
| Plain | none (today's tinted heroes stay as they are) | — |

- Put the photo in one variable, `--look-sky`, so it can be swapped in one line.
- Muheez may pick `dawn-day-2x.webp` (a bluer midday sky) instead of the sunrise one.

## Token values

| Variable | Dusk | Dawn |
| --- | --- | --- |
| page background | linear-gradient(180deg,#141118 0%,#1a1726 40%,#141118 100%) | linear-gradient(180deg,#f6f1e8 0%,#f3ede3 50%,#f6f1e8 100%) |
| --ink (main text) | #ffffff | #1c2433 |
| --ink-soft | rgba(255,255,255,.85) | rgba(28,36,51,.80) |
| --ink-muted | rgba(255,255,255,.72) | rgba(28,36,51,.66) |
| --ink-faint | rgba(255,255,255,.45) | rgba(28,36,51,.45) |
| --line | rgba(255,255,255,.10) | rgba(28,36,51,.08) |
| --field-border | rgba(255,255,255,.18) | rgba(28,36,51,.14) |
| --chip | rgba(255,255,255,.10) | #ffffff |
| --surface (cards) | rgba(255,255,255,.06), border rgba(255,255,255,.12) | rgba(255,255,255,.86), border rgba(28,36,51,.07), shadow 0 6px 22px rgba(70,55,30,.07) |
| glass over photo (stat row) | rgba(20,17,24,.42) + blur(8px), border rgba(255,255,255,.22) | rgba(255,255,255,.62) + blur(10px), shadow 0 8px 28px rgba(40,50,70,.12) |
| primary button | bg #ffffff, text #171a20 | bg #1c2433, text #ffffff |
| secondary button | border rgba(255,255,255,.3), text #ffffff | border rgba(28,36,51,.12), bg rgba(255,255,255,.72) |
| --accent (teal) | #7fe0cf | #13907c |
| section labels (FAJR · 5:34AM etc.) | #ffc27a | #b45a0e |
| Arabic Bismillah | #ffe2b8 | #8a4a12 |
| bottom nav | rgba(20,17,24,.86) + blur(10px) | rgba(250,247,241,.94) + blur(10px) |
| active tab marker | #FF742C bar 18×3 | same |
| --danger | #ff8a7a (text), #b3362b (badges) | #b3362b |
| progress / prayer arc | gradient #7fe0cf → #FFC904 → #FF742C | #13907c → #FFC904 → #FF742C |
| alert card (overdue, nudges) | linear-gradient(135deg, rgba(255,116,44,.22), rgba(255,201,4,.10)), border rgba(255,160,90,.45) | rgba(255,116,44,.16) → rgba(255,201,4,.14), border rgba(230,120,50,.35) |

- Pillar, belt and logo colours stay the same in every look.
- **Community text-only rants** sit on tinted tiles:

  | Tile | Dusk | Dawn |
  | --- | --- | --- |
  | Orange | radial rgba(255,116,44,.55) → rgba(255,201,4,.18) → #221d30 | radial rgba(255,116,44,.42) → rgba(255,201,4,.20) → #fbeede |
  | Teal | radial rgba(127,224,207,.38) → rgba(44,79,134,.30) → #1e1a2c | radial rgba(19,144,124,.30) → rgba(90,140,210,.18) → #ecf1f6 |

  See `screens/*-3-community.jpg`.
- **Readable text everywhere:** every text and background pair must reach WCAG AA (4.5:1 body, 3:1 large text). Run axe on every route in all three looks, and fix any contrast failure by changing the token, not the component.

## Every screen, not just the seven pictured

The pictures cover Today, Goals, Community, Grow (Qur'an), You, Family and Close your day. Apply the same tokens to every route under `src/routes`:

- sign-in and welcome
- onboarding
- notifications
- feed, seasons, story
- learn, money, grace, missed, donations, certificates
- billing and payments
- admin
- not-found and route errors

The website (`src/routes/website`) and `public` pages are out of scope: leave them as they are.

The Qur'an reader keeps its own reading modes. Only its frame (header, bars, sheets) follows the look.

## Tests the PR must include

- **Unit tests for Auto:**
  - one minute before and after Fajr, and before and after Maghrib
  - midnight
  - a member in a different time zone from the server
  - prayer times missing → 06:00 / 18:30
  - a stored value that is junk → Plain
- **Unit tests for the flag:** off → always Plain, and no Settings row.
- **Browser tests:** every route in plain, dawn and dusk at 390, 820 and 1440.
  - Screenshots attached to the PR.
  - Plain compared to `main`, with zero difference.
- **axe:** no contrast errors in any look.
