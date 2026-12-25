# Reading and listening to the Qur'an with no data (`c5-quran-offline`): the plan

One page, no code yet (Reviewer, #830, 25 Dec). It is built after Monday's join, offline and behind a switch, and Muheez sees
it in pictures before anything goes live. **The rule throughout:** the text, translations, tafsir and audio come only from the
source we use now (Quran Foundation, through `workers/quran`), unchanged. No one types an ayah, and nothing written by AI
explains one.

## What Quran Foundation's terms allow (Developer Terms, last updated 20 November 2026, section 3.1)

| What | Kept on the phone? | Condition |
|---|---|---|
| Ordinary API answers (what the reader gets today) | **At most 1 week** | Our Worker already keeps them 1 day. Offline copies can't be built from these answers. |
| Text, page layout, translations, tafsir (`quran_core:1`, `mushafs`, `translations`, `tafsirs`) | Yes, with no week limit | Only through **Content Sync**. The copy is synced at least every 7 days when there's a connection, applying every change (scholarly corrections arrive this way). A phone may be refreshed from our own backend's synced copy. |
| Recitation audio files | Yes, with no week limit | Only if **the member asks** for the download. The files stay in the app's private storage, not shared with other apps. They're replaced when the URL changes and deleted when the recitation leaves Content Sync, when the member removes them, when Quran Foundation asks, or if our access ends. Quran Foundation and the reciter are credited. |
| The QPC page fonts and the Hafs font | Yes | Cached or bundled while our Developer Console account is active, with Quran Foundation credited where it can be found. Never offered separately. |
| A prepackaged database in the app's build | **No** | |

**So it's allowed, but not the way we fetch now.** The text and translations need Content Sync, and the audio needs a download the member asks for.

## What a member gets

1. **Read offline, only when she asks** (Reviewer, 25 Dec: 30 to 60 MB is real money on mobile data). One row in the Qur'an
   settings, **"Save the Qur'an for offline"**, with its size. It waits for Wi-Fi unless she chooses "Use mobile data".
   - What's kept: the text, the page layout, the member's translation, and the page fonts of her chosen script.
   - Every page in Mushaf, verse and translation mode opens with no data.
   - The ayah sheet's tafsir stays online only, unless she keeps it too.
2. **Listen offline (only when she asks).**
   - "Download" on a surah, a juz or the whole Qur'an, for her chosen reciter.
   - It shows the size before it starts, waits for Wi-Fi unless she says otherwise, can be paused, and picks up again where it stopped.
   - Each downloaded surah has a tick. "Remove" is on each surah, plus "Remove all downloads".
3. **The credit,** on the Qur'an settings page and under the player: "Text, translation and recitation from Quran Foundation · Recited by …".

## Sizes (to measure on staging before building; the reader's own requests give the real numbers)

| Kept | Estimate | Note |
|---|---|---|
| Text, layout, translation | about 10 to 20 MB | Kept in IndexedDB, compressed. |
| QPC page fonts (604) | about 30 to 60 MB | Only for the QPC script. Uthmani and IndoPak use one font. |
| One reciter, the whole Qur'an | about 300 to 700 MB | Depends on the reciter's bitrate. We show the real size from the file headers before the download starts. |

The browser decides how much an app may keep. We ask for persistent storage (`navigator.storage.persist()`), show the free
space from `navigator.storage.estimate()`, and say plainly if there isn't room. An iPhone can clear a web app's storage after
weeks unused unless it's installed to the Home Screen, so the page says that once.

## How it's built, fitting `offline-wed` and `offline-open`

- **Where it's kept:** a second IndexedDB, `wmt-quran:<member>`. It's separate from `offline-wed`'s `wmt-offline:<member>` (`src/lib/offline/db.ts`), so a Qur'an download never shares a transaction or quota error with ticks.
  - Audio lives in Cache Storage under `wmt-quran-audio:<member>`, which the browser plays from directly.
  - It's never the service worker's precache. Precache files are public and come with every install, which counts as prepackaging.
- **Where it comes from:**
  - A new Content Sync job on our backend: a scheduled Worker job, with the Quran Foundation secret only there, as today. It keeps `quran_core:1`, `mushafs`, our translations and tafsirs, and syncs every day (the terms ask for at least every 7).
  - The reader service gets two signed-in routes:
    - `/v1/offline/manifest`: versions, sizes, audio URLs.
    - `/v1/offline/chunk/<n>`: the pages in blocks of about 20, from the synced copy.
  - Audio is fetched from Quran Foundation's own hosts (the `audioHosts` list) straight into the member's private cache. We never rehost it.
- **Staying current:** on each open with a connection, and at least every 7 days, the app asks for the manifest and replaces what changed. A file whose URL changed is fetched again; a recitation that left Content Sync is deleted.
- **When her copy is older than 7 days and there's still no connection,** she keeps reading and listening as before. The terms allow the last synced copy during an outage. Nothing is locked or hidden, and nothing nags. One quiet line at the foot of the Qur'an settings says "Saved for offline on 18 December. It updates by itself when you're next online." The reader shows nothing. When the connection is back, the update runs by itself (on Wi-Fi, or on mobile data if she chose that), and only the changed pages are fetched.
- **Signing out:** `offline-open`'s leaving step (`leave.ts`, OFFLINE-5) also deletes `wmt-quran:<member>` and `wmt-quran-audio:<member>`.
  - It's noted first, and finished on the next open if it's cut off, like the rest of her data.
  - The two names go in its member lists, so `leave.test.ts` fails if they're forgotten.
  - Downloads are hers, not the phone's: another member on the same phone starts with none.
- **The switch:** `VITE_QURAN_OFFLINE`. With it off, nothing changes.
- **Size budget:** all of it loads only on the Qur'an pages, never in Today's download (212 KB).

## Before any code

1. **Muheez:** which reciters may be downloaded? (Mine: all that the reader already offers.) Settled: saving is only when she asks.
2. **Quran Foundation (to Muheez; no code before both are answered):**
   - Production content read permission for Content Sync (`resources/sync`, `snapshots`) on our backend client. Prelive has only Surahs 1 and 2.
   - A written yes that on-device copies refreshed from our backend meet 3.1.
3. **Privacy page:** one line saying the Qur'an and any recitations she downloads are kept on her phone until she removes them or signs out.
4. **Pictures** at 360, 390 and 1440, Dawn and Dusk: the Settings row, a surah being downloaded, no room, offline reading, and the credit.
