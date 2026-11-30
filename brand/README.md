# Brand files

`official/` holds the three official WMT logo files, copied unchanged from Drive (WMT Design Asset folder): `WMT COLOURED.svg`, `WMT WHITE.svg`, `WMT BLACK.svg`. Never edit them.

`npm run brand` (`scripts/build-brand.mjs`) checks their SHA-256 against the Drive originals and builds everything else from them, without redrawing, stretching or recolouring:

| Output | What it is | Where it goes (Logo board) |
| --- | --- | --- |
| `src/assets/brand/wmt-coloured.svg` | Official coloured file (white lettering) | On dark and on photos: website, join, sign in, sign-in code, top left |
| `src/assets/brand/wmt-coloured-on-light.svg` | Coloured mark from WMT COLOURED + lettering from WMT BLACK, both unchanged | On white: admin console side menu, documents |
| `src/assets/brand/wmt-white.svg`, `wmt-black.svg` | Official one-colour files | White on teal or busy colour; black for print and stamps |
| `src/assets/brand/wmt-mark-*.svg` | Official file, viewBox cropped to the mark (`90 7 192 116`) | Icons, splash, small brand moments |
| `public/icons/icon-192.png`, `icon-512.png` | Mark on near-black `#0c0d10`, rounded tile | Installed app (any) |
| `public/icons/icon-maskable-*.png` | Full-bleed near-black, mark inside the 80% safe zone | Android adaptive icon |
| `public/icons/apple-touch-icon.png` | 180 px full-bleed | iPhone home screen |
| `public/icons/badge-96.png` | White mark on transparent | Android notification badge (Android uses only the alpha channel) |
| `public/favicon.svg`, `favicon.ico` | Mark on a near-black 32 px tile | Browser tab |
| `public/splash/*.png` | Coloured logo on near-black | iPhone launch screens; Android builds its own from the manifest |

Not on the five tab headers: they show the page name. Teal stays the app's accent; the logo's orange and yellow appear only in the logo and brand moments (DEC-27).

Use the `Logo` component (`src/components/Logo.tsx`) in pages. It only takes a height; the width follows the file. Preview every use at `/dev/brand`.
