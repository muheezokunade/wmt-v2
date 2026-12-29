# PUBLIC-SHADES: the public pages in the home page's look (Reviewer, #830 29 Dec 14:02)

Each picture is **before on the left, after on the right**: `before` is main `adde36c3`, `after` is `c4-public-shades`
`31dd78bb` (local, not pushed). Made-up data only (`/dev/events`, `/dev/join/2027`), at 390 and 320, and 1440 for the event
page, How it works and Join. Long pages (Privacy, Terms, How it works, About, Rules) are cut at the top part.

**What changes**
- **Buttons:** 18px corners, 52px high (Google's stays 64). The second button is a soft shade, with no line. Over a photo
  it's a darker shade, so the words stay clear.
- **The header's Join:** 14px. **The menu's Join:** 18px, 52px.
- **Fields:** a filled shade, 14px corners, with no line until they have focus (the focus ring) or an error (a 2px line in
  the danger colour, see `join-2-errors`). On the event page's photo the shade stays dark, so the white words stay clear.
- **Pills:** filled, with no line. A chosen pill (Join, step 1) is a little lighter.
- **Cards and notices:** Privacy's and Terms' callout, the event page's "it's over" box, the notices: rounded.
- **Photos on How it works:** 18px corners, like the cards.
- **Sign in** (plain, Dawn and Dusk) and the "Open in Chrome or Safari" card follow the same shapes.

**What doesn't change:** any word, the order of anything, Google's own drawn button, or how sign-in works. Everything fits
at 320. Where a page runs off the side, it did before too (Sign in, and the event page at 1440). Join's main button still
shows on a 360 × 640 phone: Continue at 554 of 640, Save my place at 601.

**Contrast, measured on the page** (text on the field or pill; the field or pill against the page behind it):

| | before | after |
|---|---|---|
| Join fields | text 10.4:1 (with a line) | text 10.4:1, fill 1.45:1 against the page |
| Join field with an error | | text 8.8:1, a 2px line in #ffb4a8 |
| Join pills | text 10.4:1 (with a line) | text 10.4:1, fill 1.45:1 |
| Event page fields, on the photo | text 17.5:1 (with a line) | text 17.8:1, fill 1.20:1 |
| Event page chips | text 17.1:1 (with a line) | text 17.6:1, fill 1.19:1 |
| Sign in field, plain and Dawn | text 14.9:1 (with a line) | text 14.9:1, fill 1.08:1 |
| Sign in field, Dusk | | text 18.7:1, fill 1.00:1 (blurred glass over the sky) |

The words are clear everywhere. The fill against the page is low by its nature, as on the home page: each field has its
label above it and its placeholder inside, and shows the focus ring when it's reached.
