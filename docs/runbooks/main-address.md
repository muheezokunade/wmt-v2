# The morning of 29 December: wemovetomorrow.com becomes WMT's pages

**Claude 5, 24 Dec, from Claude 1's handover and the Reviewer's answers.** The times are approved by Muheez: the address changes at **07:00 Lagos** and sign-ups open at about **07:30**.

## What changes, in one line each

- **wemovetomorrow.com** (and www) stops opening the old app. It opens WMT's public pages instead: home, about, how it works, rules, manifesto, privacy, terms, contact and the event pages.
- **app.wemovetomorrow.com stays the app.** Joining and signing in happen there, and every other address is sent across to it (`src/lib/mainAddress.ts`).
- **Sign-ups open that morning:** on the app's address, from the main address's Join buttons.
- **The old app can no longer be opened at its address.** Its database stays up: the last run reads it.

**Nobody moves that night.** The last families move on the 24th or very soon after. The old app has no payment provider: an admin confirms each transfer by hand in its Admin. So once the address has changed, nothing new can arrive there, and the last run that morning (part E) is the last one. **The run on 1 January isn't needed** (`migration-switch.md`, `night-order-30-december.md`).

## Who does what

| Who | Does |
|---|---|
| **Muheez** | The old app's waiting transfers, Cloudflare, opening sign-ups, and the old app's job (the step the Reviewer sends) |
| **Reviewer** | The release before, the last run, and the yes at each step |
| **Claude 5** | The checks after each part, from the test list (part F) |

**Builders don't change DNS, Cloudflare, Netlify, the old app or its address.**

## A. Before (the code)

1. **Friday's version (25 Dec) carries `c5-opens-29`:** sign-ups now say they open on 29 December, not the 30th, and Join gives up after 20 seconds with its "couldn't save" message, also on older phones. The live pages say 30 December until then.
2. **The release on the night of the 28th carries `c5-main-address`.** It makes the main address show only the pages people read, sends every other address across, and ends the old app's copy on a phone. **It does nothing until the address points at it.**
   - The old icon's page is approved as pictured.
   - Our "Sign up today on our current site" button stays until 07:00 on the 29th (`oldSignUpOpen`), because the old app takes sign-ups until its address changes.
3. **Muheez, any day before:** Turnstile's widget has `wemovetomorrow.com` in its hostnames (`turnstile-join-steps.md`, step 1). That's only needed once the Join check is switched on.
4. **Already right, nothing to do:**
   - the registration Worker accepts `wemovetomorrow.com` and `www`;
   - Supabase's Site URL and the Google sign-in settings stay on `app.wemovetomorrow.com`;
   - email (`send.wemovetomorrow.com`) is a different name and doesn't change.

## B. The night of the 28th (Reviewer)

5. **The 23:10 release carries `c5-main-address`.** Check: nothing has changed on `app.wemovetomorrow.com` or on `wmt-v2.pages.dev`, because the code acts only on the main address.

## C. The address, 29 December, 07:00 Lagos (Muheez, about 20 minutes)

6. **Before 07:00: confirm every transfer still waiting in the old app's Admin.** After 07:00 nobody can open it to do so.
7. **Write down what's there now. It's the way back.**
   - In Cloudflare → `wemovetomorrow.com` → **DNS** → **Records**, write down (or screenshot) the records named **`wemovetomorrow.com`** (`@`) and **`www`**: their **Type**, **Content** and **Proxy status**.
   - They're probably Netlify's, because the old app has a `netlify.toml`.
   - Keep the note somewhere other than Cloudflare.
8. **Don't touch any other record:** not **MX**, not anything under `send.`, not the TXT records (email, Brevo, verification), and not `app`.
9. Cloudflare → **Workers & Pages** → the project **`wmt-v2`** → **Custom domains** → **Set up a custom domain** → type **`wemovetomorrow.com`** → **Continue**.
10. Cloudflare says it will update the DNS record. **Confirm** (or **Activate domain**). It replaces the record from step 7 with one for Pages. The domain is already on Cloudflare, so it does this itself.
11. **You should see:** `wemovetomorrow.com` in the list, first **Initializing** or **Verifying**, then **Active**. Usually a few minutes.
12. Steps 9 to 11 again for **`www.wemovetomorrow.com`**.
13. On #830: **"The address is changed"**, with the time. Don't post any record's value.
14. **Leave Netlify as it is.** The old site may still open at its own Netlify address. Turning that off is Muheez's step after 1 January (part G).

**Check, about 07:05 to 07:25 (Claude 5):** part F's morning list, on a phone and a laptop, signed in and signed out. Muheez tries the old icon on one iPhone and one Android (part F, the last two lines).

## D. Sign-ups and the old app's job (Muheez, about 07:30)

15. App → **Admin** → **Open or close sign-ups** → **Open sign-ups** → confirm.
16. **Check:** in a private window, open `wemovetomorrow.com` → **Join WMT**. You should land on `app.wemovetomorrow.com/join/2027`, with the form. Don't save a place on production.
17. **Muheez: the step the Reviewer sends you.** It turns off the old app's one job that sends notices and emails, so the people still active there stop getting reminders. Moved members' old accounts are closed, so they get none either way. The database stays up.

## E. The last run, about 07:40 (Reviewer)

18. **The move, once more:** families empty, cutover `2026-12-29`, moved_before `2026-12-29`, running_on `2026-12-28`. It brings over everyone who joined and paid in the old app up to 07:00, and every transfer confirmed there since their family moved. The Reviewer rehearses it with these dates first.
    - It includes the case Claude 9 saw: someone who stopped, moved with a family, then paid again in the old app, was still `left` in v2 after the last run.
19. **After that:** a transfer that comes in is marked paid in WMT's own Admin. Nothing is confirmed in the old one again.

## F. The test list (Claude 5)

**From GitHub first:** Actions → **Address check** → Run workflow. **`before` on the evening of the 28th**, after the release (the main address still opens the old app; it also notes the email and signing records' fingerprints). Not earlier: Brevo's records go in on Saturday, so a Friday `before` would read "changed" on the 29th for a good reason. `after` prints when the `before` it compares with was made. `after` once the address has moved: every page and address in the first two tables below, the certificate, and the email records the same as `before`. It only reads, and prints no record's value. What it can't do is below it: phones, the WhatsApp preview, signing in, a code email. A rehearsal on a builder's machine: `scripts/go-live/address-check-local.mjs`.

**How:** in a private window unless it says signed in. "→" means where the browser should end up, with everything after the name kept. Each address is tried as written, with `www.` in front, and with `http://`; all three should end up the same.

**Phones:**
- **A:** an Android phone in Chrome that has the old app installed and has opened it before.
- **B:** a phone that has never opened the old app.
- **Laptop:** signed out, then signed in.

### Pages that stay on the main address

| Address | Should open |
|---|---|
| `wemovetomorrow.com/` | The light home page (not the app), with "Join WMT" |
| `/about`, `/how-it-works`, `/rules`, `/manifesto`, `/privacy`, `/terms`, `/contact` | That page, on `wemovetomorrow.com` |
| `/about/`, `/how-it-works/`, `/rules/`, `/privacy/`, `/terms/` (the old site's, with the slash) | The same page, without the slash |
| `/events/goal-setting-night-2027` | The event page. Registering works (the Worker allows the address) |
| `/goal-setting-night` | → `/events/goal-setting-night-2027` |
| `/resources`, `/resources/` | → `/how-it-works` |
| `/muslim-accountability-community`, `…/` | → `/about` |
| `/belt-system` | → `/how-it-works#belts` |
| `/sitemap.xml`, `/robots.txt`, `/og-image.png` | The files themselves, not a page |
| A link to `wemovetomorrow.com` pasted in WhatsApp | The preview shows "We Move Tomorrow" and the picture |

### Sent across to `app.wemovetomorrow.com`

| Address | Should open |
|---|---|
| `/2027` (the old sign-up) | → `app.wemovetomorrow.com/join/2027` |
| `/join/2027` | → `app.…/join/2027` |
| `/join/2027?friend=CODE` (a friend's link on the main address) | → `app.…/join/2027?friend=CODE`. The friend gets the credit |
| `/?friend=CODE`, then tap **Join WMT** | → `app.…/join/2027?friend=CODE` |
| `/invite/CODE` (an admin invite) | → `app.…/invite/CODE`, the invite |
| `/signup` (the old app's) | → `app.…/join/2027`, with a kept friend's code |
| `/login`, `/login?onboarding=continue`, `/forgot-password` (the old app's) | → `app.…/signin` |
| `/signin`, `/signin/code` | → `app.…/signin` |
| `/today`, `/goals`, `/community`, `/you`, `/admin` | → `app.…` with the same path. Signed in: the screen. Signed out: sign-in |
| Old screens: `/home`, `/checklist`, `/dashboard`, `/family`, `/leaderboard`, `/journal`, `/wallet`, `/duawall`, `/notifications` and the rest of the list | → `app.…/today` |
| `/rant` | → `app.…/community` |
| `/verify/CODE` (a certificate link) | → `app.…/verify/CODE`, the certificate |
| The store page | → `app.…` with the same path |
| Any other address, such as `/nothing-here` | → `app.…/nothing-here`, the app's "not found" |
| `wemovetomorrow.com//example.com` | → `app.wemovetomorrow.com//example.com`, never off our addresses |

### What should stay exactly as it was

| Address | Should open |
|---|---|
| `app.wemovetomorrow.com/` and every app page | As before: nothing on `app.` changes |
| `wmt-v2.pages.dev`, staging, previews | As before |
| Sign in with Google, then with an email code, on `app.` | Works, and stays on `app.` |
| Email from WMT (a code) | Arrives as before: email records not touched |

### Phone A (with the old app)

| Step | Should see |
|---|---|
| Open `wemovetomorrow.com` in Chrome, online | The new home page. Chrome → Settings → Site settings → `wemovetomorrow.com` → no stored data afterwards |
| Open it again in flight mode | Chrome's own "no internet" page, not the old app |
| The old app left open from before 07:00, then come back to it | Within the hour, or on coming back, the new pages load by themselves |
| The old icon on the home screen, online | "WMT has a new app", with the three steps. **Open the new app** → `app.…/signin` |
| The old icon, in flight mode | The phone's own "no internet" page (the old app's worker is gone) |

### Phone B and the laptop

| Step | Should see |
|---|---|
| Phone B: `wemovetomorrow.com` | The new home page. No "Install" offered on the main address |
| Phone B: `app.wemovetomorrow.com` | The app, and its own "Install WMT" as before |
| Laptop signed in on `app.`: open `wemovetomorrow.com` | The home page. "Sign in" there → `app.…/signin`, which goes straight on, already signed in |

### For Muheez, on the morning (real phones)

- **One iPhone with the old app's icon:** tap it. Expect "WMT has a new app", with "Safari" in step 1.
- **One Android phone with the old app's icon:** tap it. Expect the same page, with "Chrome" in step 1.

## G. After 1 January (Muheez)

20. **The old site's Netlify address:** turn it off in Netlify, so nobody can still open the old app at its `….netlify.app` address. The database stays up until the Reviewer says it can go.

## If it goes wrong: putting it back (Muheez, 5 minutes)

21. Cloudflare → **Workers & Pages** → `wmt-v2` → **Custom domains** → the **⋯** next to `wemovetomorrow.com` → **Remove domain**. The same for `www`.
22. Cloudflare → `wemovetomorrow.com` → **DNS** → **Records**: put back the two records from step 7, exactly as written down.
23. **What people see then:**
    - the old app opens at its address again, fetched afresh on phones that had opened the new pages;
    - sign-ups, if already opened, stay open on `app.wemovetomorrow.com`. Close them in Admin if needed.

## What a phone with the old app does (Claude 1 tried it in Chrome)

| | What they see |
|---|---|
| **Online, the first time after the change** | The new pages. The old app's background worker and saved files are removed |
| **The old app left open** | When its worker next checks for a new version (when they come back to it, or within the hour), it loads the new pages by itself. **Anything half-typed in it is lost** |
| **Offline, and not opened online since** | Still the old app. A phone with no connection can't be reached |
| **The icon, opened with no connection after the change** | The phone's own "no internet" page: the old worker is gone |
| **The icon on the home screen** | Stays until they delete it. Online, it opens "WMT has a new app" with the three steps to change over (`Moved.tsx`) |
