# Test yourself (`c5-hifdh-test`): the plan

One page, no code yet (Reviewer, #830, 25 Dec). It's built after Monday's join, behind a switch, and Muheez sees it in pictures first.

The member tests her own memorisation: "finish the ayah", and a list of the words she keeps forgetting. Two rules hold throughout:
- **She marks herself.** Nothing listens, records, scores or judges.
- **The text is the source's.** The ayaat come from the reader (Quran Foundation, through `workers/quran`), unchanged. Nobody types an ayah, and nothing written by AI explains one.

## What exists, and what's reused

- **Memorise** (`src/routes/quran/Memorise.tsx`, N-63) already hides an ayah, or word by word, behind dots the length of each word. A tap shows it.
- **The revision bank** (`revisionBank` in `src/lib/quran.ts`):
  - Each memorised portion (`quran_hifdh_logs`) comes back after 1, 3, 7, 14 or 30 days.
  - It moves out one step each time she marks it firm (4 or 5 of 5), and starts over when she doesn't.
  - "How firm did it feel?" (`LogRevision`, N-64) logs that.
- So the test is a new way to practise a portion that's already in the bank, and it ends in the same "How firm did it feel?".

## How it works for a member

1. **Start:**
   - From a portion on the revision day ("Revise Al-Mulk 1 to 10", already there), or from Memorise.
   - A new button: **"Test yourself"**.
2. **Finish the ayah:**
   - She sees the start of an ayah from the source: its first few words, about a third of it, never cut mid-word.
   - **A short ayah of one to three words** (103:1, for example) has no useful third. Instead, the end of the ayah before it shows as the cue, also from the source, and the whole short ayah is hidden. For the first ayah of a surah with no ayah before it in the portion, the surah's name is the cue.
   - The rest is dots, as in Memorise. She recites the rest aloud or in her head.
   - She taps **Show**, and the whole ayah appears.
   - She marks herself with **"I had it"** or **"Not yet"**. Either way, the next ayah follows, in order or shuffled within the portion (her choice).
3. **The words she keeps forgetting:**
   - While the ayah is shown, any word can be tapped to mark **"I forgot this word"**. Marked words sit on a light shade, so they don't rest on colour alone.
   - Each marked word goes on her list, **"Words to watch"**.
4. **The end:**
   - Her count, in her own words: "You had 8 of 10. 2 to go over again." There's no score, no percentage and no grade.
   - Then the existing **"How firm did it feel?"**: one tap, which logs the revision in the bank exactly as today.
   - **What the test changes is only her own choice of firmness.** The test result is shown to her, never used to set it. (So "Not yet" on half the ayaat doesn't reset anything by itself.)
5. **Words to watch** (Memorise › "Words to watch"):
   - Each word with its ayah from the source, the word on a light shade.
   - A tap opens that ayah in Memorise, by word.
   - Each has **"I know it now"**, which takes it off the list. A word she marks "I had it" in three tests in a row goes off by itself, and she's told.
   - **Feeding the revision days:** on a portion's revision day, its words to watch come first ("2 words to watch in this portion"), before the rest. They change nothing about when it's due. That stays the bank's 1, 3, 7, 14 and 30 days.

## What's stored

One private table, `quran_words_to_watch`:
- **Columns:** member, space, `verse_key`, `word_position` (the source's own position), `misses`, `knowns_in_a_row`, `first_marked`, `last_marked`.
- **Never the word's text:** it's always read from the source when shown, so a correction from the source reaches it.
- **Who reads it:** only she can read or change her rows. Not her family, her circle, the facilitator or admins.
- **Leaving and export:** it goes with her other Qur'an data when she leaves or deletes her account, and it's in her data export, as `quran_hifdh_logs` is.

A test leaves no row of its own. Only the words to watch and, if she logs it, the revision she already logs today.

## Not part of this

There's no timer, no streak, no leaderboard and no badge. Nothing is shared with a circle, and it never ticks an action or counts for a day.

## Agreed (Reviewer, 25 Dec 20:11)

1. Each ayah starts with its first third. Muheez sees it in the pictures.
2. A word leaves "Words to watch" by itself after three "I had it" in a row, and she's told: "You've had *this word* three times. It's off your list." The word itself comes from the source.
3. **Pictures** at 360, 390 and 1440, Dawn and Dusk: the start, an ayah shown with a marked word, the end, "Words to watch", and a revision day with its words to watch first.
