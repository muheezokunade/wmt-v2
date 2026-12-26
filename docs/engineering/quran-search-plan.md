# Searching the Qur'an by its translation (`c5-quran-search`): the plan

One page, no code yet. **Accepted with (a), English only for now (Reviewer, #830, 26 Dec 14:57).** It's built offline, behind a switch, and Muheez sees it in pictures before anything goes live. The
rule throughout (Reviewer, #830, 25 Dec): **words in the source's translations only, no AI.** A member types "patience" and
sees the ayaat whose translation has it. Nobody types an ayah, nothing is reworded, and no meaning is suggested.

## Where the matches come from

| Her translation | Read from today | Search |
|---|---|---|
| English (Dr. Mustafa Khattab, the Clear Quran, `131`, or Abdel Haleem, `85`) | Quran Foundation, through `workers/quran` | **Quran Foundation's own search** (`/content/api/v4/search`), limited with its translation filter to **the one translation she reads**, and `locale=en`. A match in the other English translation never shows under her translation's name. Its answer has the ayah key, the matching translation text with the matched words marked, and the translation's id and name. |
| Yoruba, Hausa | QuranEnc.com (`workers/quran/src/ayah.ts`) | **No search on QuranEnc's API.** It has a search for tafsir only. See "Before any code", question 2. |
| Arabic only | Quran Foundation | Not in the first version. The brief is about translations. |

**What "match" means is the source's, not ours.** Quran Foundation finds whole words with its own English stemming, so
"patience" can also find "patient". All the words she types must be in the same ayah's translation. We add no synonyms,
spelling fixes or AI of our own, and we don't rank. We keep the source's order.

**Only translation matches are shown.** The source also searches the Arabic and puts those matches first. A result with no
marked word in her translation is dropped, so she never sees an ayah without seeing why it's there.

## What a member sees

1. **A search field at the top of the Qur'an page** ("Search the translation"), with her translation's name under it: "In
   the Clear Quran (English)". From 2 letters, after a 300 ms pause in her typing. At most 250 characters, the source's limit.
2. **Each result:** the surah's name and number with the ayah ("Al-Baqarah 2:153"), then **the whole of her translation of
   that ayah**, never a cut piece, with the matched words in bold. If the source sends an excerpt, the route fetches the full
   text by its key. Footnote marks (`<sup>`) are dropped as the reader drops them, so no number sticks to a word ("patience1"). The marking comes from the source's `<em>`. We turn it into bold ourselves and never insert
   the source's HTML, so nothing else in the text can run. "Show more" fetches the next 20.
3. **Tapping a result** opens the reader on that ayah's page (`mushafAyah`) with its sheet open, as a saved ayah does today.
4. **Nothing found:** "No ayah in the Clear Quran has those words." It doesn't offer other words. It shows only when the
   source has no more pages. A page left empty after the Arabic-only matches are dropped makes the route fetch the next
   one, up to 3 pages for each "Show more".
5. **Someone who reads in Yoruba, Hausa or Arabic only** sees "Search works in English for now" under the field. Her
   results are in English, named as such ("In the Clear Quran (English)"), and the ayah opens in her own reading.
6. **No connection:** "Search needs a connection." Reading keeps working as it does now.
7. **The credit,** once under the results: "Search and translation from Quran Foundation".

## How it's built

- **The reader service** gets one signed-in route, `GET /v1/search?q=…&page=n`. Only English is allowed for now.
  - It calls the source with the two translation ids, 20 per page, using the same token and secret as today. The secret
    stays on the server.
  - It sends back only the ayah key, the translation id and name, and the text split into plain and marked pieces.
  - It keeps each answer for a day, like the reader's other answers. The terms allow ordinary answers for at most a week.
- **What's typed goes to Quran Foundation, and nothing else does:** only the words, never her name, id, group or address.
  The route calls the source with our own server credentials, so nothing about her travels with the words. The Privacy
  page gets one sentence, which goes to Muheez with the pictures: "When you search the Qur'an, the words you type are sent
  to Quran Foundation to find the ayaat. Nothing about you is sent with them, and we don't keep your searches."
- **Logs never hold what she typed:** only the event, its status and the time taken, as `reader_upstream_failed` does today.
  Nothing she searches is kept on our side, and nothing on her phone after the page closes. No recent searches in this version.
- **Limits:** the route refuses more than 30 searches a minute per member, so a held key can't use up our share of the
  source. The source's own limit answers 429, and then she sees "Too many searches. Try again in a minute."
- **The switch:** `VITE_QURAN_SEARCH`. With it off, the Qur'an page is as it is now.
- **Size:** the search loads with the Qur'an pages only, never in Today's download (212 KB).
- **Tests:**
  - the worker refuses a signed-out search and any language but English;
  - only her one translation is asked for, and a match in the other is never shown;
  - a result with no marked translation word is dropped, and an empty page fetches the next, up to 3;
  - an excerpt is replaced by the whole translation of the ayah, and footnote marks are dropped;
  - `<em>` and any other tag become plain text or bold, never HTML;
  - no search text appears in a log line;
  - the page shows its empty, no-connection and too-many states.
  - Fixtures are recorded from staging, with keys and translations only. No member's search is ever recorded.

## Before any code

1. **Muheez, with the pictures:** is English only for the first version all right? (Mine: yes. It's what the source can search today.)
2. **Yoruba and Hausa: (a), accepted.** The question goes to Quran Foundation, and it's written out below.
   - **(a)** Ask Quran Foundation whether its search covers Yoruba and Hausa translations, and whether they're the ones
     members read (QuranEnc's). If they aren't the same, a member would find an ayah through different words from the
     ones she then reads.
   - **(b)** Keep QuranEnc's whole Yoruba and Hausa translations on our server and search them there. Their terms allow it
     unchanged, credited, with the version, and kept up to date. It's our own copy, though, so it waits for Muheez's yes.
3. **Also Quran Foundation:** does `/search` need its own scope for our backend client, and does prelive search the whole Qur'an
   or only Surahs 1 and 2, as its content does? I'll try both on staging first. Neither changes the plan.
4. **Pictures** at 360, 390 and 1440, Dawn and Dusk: the field, "patience" with results, nothing found, no connection,
   and an ayah opened from a result.

## The question for Quran Foundation (for Muheez to send)

> We use the Content API for WMT's Qur'an reader, with English translations 131 and 85 from you and Yoruba and Hausa
> translations from QuranEnc.com. We'd like members to search the Qur'an by its translation, using your Search endpoint
> from our backend only. (1) Does your search cover Yoruba and Hausa translations, and if so, which ones? Are they the same
> as QuranEnc's? (2) Does our backend client need its own scope for `/content/api/v4/search`? (3) May we keep a search
> answer on our server for one day, as we do with other Content API answers?

The offline question no longer needs a letter: Reviewer, #830, 26 Dec 15:02. Content Sync is open to our credentials.
