# PUBLIC-SHADES, the Reviewer's six fixes (#830, 29 Dec 14:53)

Main `adde36c3` on the left, `c4-public-shades` `36eea8f1` (local) on the right. Made-up data only.

1. **"Read our manifesto"** and **"Add to calendar"** (`event-*`) now use the soft shade, as Contact's second button does.
   The darker shade stays only on the home page's bright photos. `home-*` is there to show the home page is unchanged:
   it is pixel for pixel main's.
2. **The four chips** (Faith, Health, Learning, Work) use the same soft shade.
3. **The three fields on the photo** are now a nearly solid slate shade, 12px apart. This is measured from the pixels,
   with each field hidden to find what is behind it:

   | | 390 | 320 | 1440 |
   |---|---|---|---|
   | Field against the photo's darkest part (before) | 1.08–1.12:1 | 1.08–1.13:1 | 1.04–1.08:1 |
   | Field against the photo's darkest part (after) | 1.78–1.80:1 | 1.78–1.79:1 | 1.76–1.81:1 |
   | White words on the field (after) | 10.1–10.6:1 | 10.1–10.6:1 | 10.1–10.8:1 |

4. **Join with errors** (`join-2-errors-*`): First name, WhatsApp and Email all have the 2px line now. Before, the
   field's own border outranked the error line except on the focused field.
5. **Sign in at Dusk** (`signin-dusk-*`): the field is lighter. Measured from the pixels against the sky behind it, the
   field moves from 1.23:1 to 1.38–1.45:1 at 390, and from 1.47:1 to 1.32–1.40:1 at 1440 (that's the horizon, where it
   was already clear). White words: 7.7:1 at 390 and 5.4:1 at 1440. My earlier 1.00:1 left out the sky and the blur.
6. **The menu** (`menu-*`): no hairlines between the rows.
