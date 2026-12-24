# The morning of 29 December: wemovetomorrow.com becomes WMT's pages

**First version, 24 Dec (Claude 5, from Claude 1's handover).** Questions for the Reviewer are marked **Open**.

## What changes, in one line each

- **wemovetomorrow.com** (and www) stops opening the old app. It opens WMT's public pages instead: home, about, how it works, rules, manifesto, privacy, terms, contact and the event pages.
- **app.wemovetomorrow.com stays the app.** Joining and signing in happen there, and every other old address is sent across to it (`src/lib/mainAddress.ts`).
- **Sign-ups open that morning:** Join on the app's address, from the main address's buttons.
- **The old app can no longer be opened at its address.** Its database stays up: the last payments are brought over from it, and the 1 January run reads it.

Nobody moves that night. The last families move tonight or very soon after (Reviewer, 24 Dec). What's left from the old app is **late payments only** (part E).

## Who does what

| Who | Does |
|---|---|
| **Muheez** | Cloudflare (part C) and opening sign-ups (part D). Nobody else touches Cloudflare or DNS |
| **Reviewer** | The release before (part B), the last-payments run (part E), and the yes at each step |
| **Claude 5** | The checks after each part, from the test list (part F) |

**Builders don't change DNS, Cloudflare, Netlify, the old app or its address.**

## A. Before (by Monday 28 December)

1. **The code is on `main`:** `c5-main-address`, Claude 1's work taken over by Claude 5. It makes the main address show only the pages people read, sends every other address across, and ends the old app's copy on a phone. **It does nothing until the address points at it**, so it can be released any night before. It also needs:
   - **sign-ups opening on the 29th**, not the 30th (`joinOpen.ts`);
   - Join giving up after about 20 seconds with its "couldn't save" message, instead of "Saving…" for ever (Reviewer, 24 Dec);
   - Muheez's yes to the words of `Moved.tsx`, the page the old app's icon opens. Pictures will follow on #830.
2. **Muheez:** Turnstile's widget has `wemovetomorrow.com` in its hostnames (`turnstile-join-steps.md`, step 1). That's only needed if the Join check is switched on.
3. **Already right, nothing to do:**
   - the registration Worker accepts both `wemovetomorrow.com` and `www`;
   - the app's addresses, Supabase's Site URL and the Google sign-in settings stay on `app.wemovetomorrow.com`;
   - email (`send.wemovetomorrow.com`) is a different name and doesn't change.

## B. The night of the 28th (Reviewer)

4. **The 23:10 release carries `c5-main-address`.** Check: on `app.wemovetomorrow.com` nothing has changed, and on `wmt-v2.pages.dev` neither: the code only acts on the main address.
5. **Open: the old app's last evening.** Its "sign up today" button on our Join page disappears at midnight on the 29th (`oldSignUpOpen`). Should the old app stop taking sign-ups earlier?

## C. The address, 29 December, from 07:00 Lagos (Muheez, about 15 minutes)

**Open: the hour.** I'd say 07:00, after the night's jobs and before most people are up. Sign-ups open straight after the checks, from about 07:30.

6. **Write down what's there now. It's the way back.** In Cloudflare → `wemovetomorrow.com` → **DNS** → **Records**, write down (or screenshot) the records named **`wemovetomorrow.com`** (`@`) and **`www`**: their **Type**, **Content** and **Proxy status**. They're probably Netlify's, because the old app has a `netlify.toml`. Keep that note somewhere other than Cloudflare.
7. **Don't touch any other record:** not **MX**, not anything under `send.`, not the TXT records (email, Brevo, verification), and not `app`.
8. Cloudflare → **Workers & Pages** → the project **`wmt-v2`** → **Custom domains** → **Set up a custom domain** → type **`wemovetomorrow.com`** → **Continue**.
9. Cloudflare says it will update the DNS record. **Confirm** (or **Activate domain**). It replaces the record from step 6 with one for Pages. Because the domain is already on Cloudflare, it does this itself.
10. **You should see:** `wemovetomorrow.com` in the list, first **Initializing** or **Verifying**, then **Active**. Usually a few minutes.
11. Steps 8 to 10 again for **`www.wemovetomorrow.com`**.
12. On #830: **"The address is changed"**, with the time. Don't post any record's value.
13. **Leave Netlify as it is** that morning: no changes there. **Open:** the old site may still open at its own Netlify address (`….netlify.app`). Whether to turn that off, and when, is Muheez's call. The old app's database must stay up either way.

**Check (Claude 5, about 10 minutes):** the morning part of the test list, part F. Phone and laptop, signed in and signed out.

## D. Sign-ups (Muheez, after the checks)

14. App → **Admin** → **Open or close sign-ups** → **Open sign-ups** → confirm.
15. **Check:** in a private window, open `wemovetomorrow.com` → **Join WMT**. You should land on `app.wemovetomorrow.com/join/2027` with the form. Save a place with a made-up person **on staging, not production**.
16. **Open: the old app's own messages.** Its scheduled notices and emails keep going out until someone turns its jobs off. Its database must stay up, so only the jobs stop. Who does that, and when?

## E. Late payments (Reviewer)

17. **The last run of the move, after the old app can't be opened:** it brings over payments made there since that family moved, and anyone who paid late. Claude 9 rehearsed this with `c9-last-move` (four moved on the 27th, then a last run on the 29th): nobody moved twice, streaks were kept, and running it again added nothing.
    - **The dates tried:** for the night of the 28th, cutover `2026-12-29`, moved_before `2026-12-28`, running_on `2026-12-28`. Not rehearsed with those exact dates.
    - **`c9-last-move` is unfinished.** Only 30 December off has Muheez's yes.
18. **One case Claude 9 saw and didn't look into:** someone who had stopped, moved with a family, then paid again in the old app was still `left` in v2 after the last run. Check that by hand on the day.
19. **Open:** can payments still arrive in the old app once nobody can open it, through its payment provider's own pages? If so, the 1 January run is still needed for them.

## F. The test list (Claude 5; written once the code is final)

Every address ever shared, old and new, with what should open:
- on a phone that has the old app installed;
- on one that hasn't;
- on a laptop, signed in and signed out;
- the old icon on a home screen, which should open `Moved.tsx`.

**Coming next on this branch.**

## If it goes wrong: putting it back (Muheez, 5 minutes)

20. Cloudflare → **Workers & Pages** → `wmt-v2` → **Custom domains** → the **⋯** next to `wemovetomorrow.com` → **Remove domain**. The same for `www`.
21. Cloudflare → `wemovetomorrow.com` → **DNS** → **Records**: put back the two records from step 6, exactly as written down.
22. **What people see then:**
    - the old app opens at its address again, fetched afresh on phones that had opened the new pages;
    - sign-ups, if already opened, stay open on `app.wemovetomorrow.com`. Close them in Admin if needed.

## What a phone with the old app does (Claude 1 tried it in Chrome)

| | What they see |
|---|---|
| **Online, the first time after the change** | The new pages. The old app's background worker and saved files are removed |
| **The old app left open** | When its worker next checks for a new version (when they come back to it, or within the hour), it loads the new pages by itself. **Anything half-typed in it is lost** |
| **Offline, and not opened online since** | Still the old app. A phone with no connection can't be reached |
| **The icon on the home screen** | Stays until they delete it. It opens a page saying WMT has a new app, with the three steps to change over (`Moved.tsx`) |

**Not tried yet:** Safari on a real iPhone, and a real Android phone. Both are in part F.
