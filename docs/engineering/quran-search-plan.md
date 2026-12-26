# Searching the Qur'an by its translation (`c5-quran-search`): the plan

One page, no code yet. It's built offline, behind a switch, and Muheez sees it in pictures before anything goes live. The
rule throughout (Reviewer, #830, 25 Dec): **words in the source's translations only, no AI.** A member types "patience" and
sees the ayaat whose translation has it. Nobody types an ayah, nothing is reworded, and no meaning is suggested.

## Where the matches come from

| Her translation | Read from today | Search |
|---|---|---|
| English (Dr. Mustafa Khattab, the Clear Quran, `131`, and Abdel Haleem, `85`) | Quran Foundation, through `workers/quran` | **Quran Foundation's own search** (`/content/api/v4/search`), limited to those two translations with its translation filter and `locale=en`. Its answer has the ayah key, the matching translation text with the matched words marked, and the translation's id and name. |
| Yoruba, Hausa | QuranEnc.com (`workers/quran/src/ayah.ts`) | **No search on QuranEnc's API.** It has a search for tafsir only. See "Before any code", question 2. |
| Arabic only | Quran Foundation | Not in the first version. The brief is about translations. |

**What "match" means is the source's, not ours.** Quran Foundation finds whole words with its own English stemming, so
"patience" can also find "patient". All the words she types must be in the same ayah's translation. We add no synonyms,
spelling fixes or AI of our own, and we don't rank. We keep the source's order.

**Only translation matches are shown.** The source also searches the Arabic and puts those matches first. A result with no
marked word in `131` or `85` is dropped, so she never sees an ayah without seeing why it's there.

## What a member sees

1. **A search field at the top of the Qur'an page** ("Search the translation"), with her translation's name under it: "In
   the Clear Quran (English)". From 2 letters, after a 300 ms pause in her typing. At most 250 characters, the source's limit.
2. **Each result:** the surah's name and number with the ayah ("Al-Baqarah 2:153"), then her translation's sentence with
   the matched words in bold. The marking comes from the source's `<em>`. We turn it into bold ourselves and never insert
   the source's HTML, so nothing else in the text can run. "Show more" fetches the next 20.
3. **Tapping a result** opens the reader on that ayah's page (`mushafAyah`) with its sheet open, as a saved ayah does today.
4. **Nothing found:** "No ayah in the Clear Quran has those words." It doesn't offer other words.
5. **No connection:** "Search needs a connection." Reading keeps working as it does now.
6. **The credit,** once under the results: "Search and translation from Quran Foundation".

## How it's built

- **The reader service** gets one signed-in route, `GET /v1/search?q=…&page=n`. Only English is allowed for now.
  - It calls the source with the two translation ids, 20 per page, using the same token and secret as today. The secret
    stays on the server.
  - It sends back only the ayah key, the translation id and name, and the text split into plain and marked pieces.
  - It keeps each answer for a day, like the reader's other answers. The terms allow ordinary answers for at most a week.
- **Logs never hold what she typed:** only the event, its status and the time taken, as `reader_upstream_failed` does today.
  Nothing she searches is kept on our side, and nothing on her phone after the page closes. No recent searches in this version.
- **Limits:** the route refuses more than 30 searches a minute per member, so a held key can't use up our share of the
  source. The source's own limit answers 429, and then she sees "Too many searches. Try again in a minute."
- **The switch:** `VITE_QURAN_SEARCH`. With it off, the Qur'an page is as it is now.
- **Size:** the search loads with the Qur'an pages only, never in Today's download (212 KB).
- **Tests:**
  - the worker refuses a signed-out search and any language but English;
  - a result with no marked translation word is dropped;
  - `<em>` and any other tag become plain text or bold, never HTML;
  - no search text appears in a log line;
  - the page shows its empty, no-connection and too-many states.
  - Fixtures are recorded from staging, with keys and translations only. No member's search is ever recorded.

## Before any code

1. **Muheez:** is English only for the first version all right? (Mine: yes. It's what the source can search today.)
2. **Yoruba and Hausa:** there are two honest ways, and I'd pick (a).
   - **(a)** Ask Quran Foundation whether its search covers Yoruba and Hausa translations, and whether they're the ones
     members read (QuranEnc's). If they aren't the same, a member would find an ayah through different words from the
     ones she then reads.
   - **(b)** Keep QuranEnc's whole Yoruba and Hausa translations on our server and search them there. Their terms allow it
     unchanged, credited, with the version, and kept up to date. It's our own copy, though, so it waits for Muheez's yes.
3. **Quran Foundation:** does `/search` need its own scope for our backend client, and does prelive search the whole Qur'an
   or only Surahs 1 and 2, as its content does? I'll try both on staging first. Neither changes the plan.
4. **Pictures** at 360, 390 and 1440, Dawn and Dusk: the field, "patience" with results, nothing found, no connection,
   and an ayah opened from a result.
