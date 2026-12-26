# Saturday 26 December: wemovetomorrow.com becomes WMT's pages

**Moved from Sunday to today, plan A** (Muheez's yes, #830 26 Dec 08:45). It starts when Muheez is at the laptop, before about 18:00, and only after the Reviewer's "GO, the address" (given 09:05).

**Claude 5, 24 Dec, from Claude 1's handover and the Reviewer's answers.** The dates are approved by Muheez (24 Dec, #830 21:35), and replace the 28th and 29th everywhere:

| What | When (Lagos) |
|---|---|
| The release with `c5-main-address` | Friday 25 December, 23:10 (or Saturday 23:10 if it isn't ready) |
| Sign-ups open on `app.wemovetomorrow.com/join/2027` | **Saturday 26 December, about 07:30** |
| wemovetomorrow.com becomes the new pages | **Saturday 26 December, on Muheez's laptop, before about 18:00** |
| The last run for old-app sign-ups | The same day, after the address change |

The Goal-Setting Night stays on 30 December at 20:30.

## What changes, in one line each

- **wemovetomorrow.com** (and www) stops opening the old app. It opens WMT's public pages instead: home, about, how it works, rules, manifesto, privacy, terms, contact and the event pages.
- **app.wemovetomorrow.com stays the app.** Joining and signing in happen there, and every other address is sent across to it (`src/lib/mainAddress.ts`).
- **Sign-ups opened on Saturday morning,** on the app's address. From the address change, the main address's Join buttons lead there too.
- **The old app can no longer be opened at its address.** Its database stays up: the last run reads it.

**Nobody moves that night.** The last families move on the 24th or very soon after. The old app has no payment provider: an admin confirms each transfer by hand in its Admin. So once the address has changed, nothing new can arrive there, and the last run that day (part E) is the last one. **The run on 1 January isn't needed** (`migration-switch.md`, `night-order-30-december.md`).

## Who does what

| Who | Does |
|---|---|
| **Muheez** | Moving the domain's DNS to Cloudflare (part C0, with Claude 1 if he likes), the old app's waiting transfers, Cloudflare, opening sign-ups, and the old app's job (the step the Reviewer sends) |
| **Reviewer** | The release before, the last run, and the yes at each step |
| **Claude 5** | The checks after each part, from the test list (part F) |

**Builders don't change DNS, Cloudflare, Netlify, the old app or its address.**

## A. Before (the code)

1. **Friday's release (25 Dec, `c5-friday`) carries `c5-main-address`, with the new dates.** It makes the main address show only the pages people read, sends every other address across, and ends the old app's copy on a phone. **It does nothing until the address points at it.**
   - Until sign-ups open, the pages say they open on **26 December** (`joinOpen.ts`). If the release slips to Saturday, tonight's version says "30 December" until the switch at 07:30, which the Reviewer accepted.
   - The old icon's page is approved as pictured.
   - Our "Sign up today on our current site" button stays until **12:00 on Sunday 27th** (`oldSignUpOpen`), because the old app takes sign-ups until its address changes. With the change on Saturday nothing needs changing: the button shows only while sign-ups are closed, and they're open. If they were closed again, it leads to `wemovetomorrow.com/2027`, which then sends on to `app.…/join/2027`.
3. **Muheez, any day before:** Turnstile's widget has `wemovetomorrow.com` in its hostnames (`turnstile-join-steps.md`, step 1). That's only needed once the Join check is switched on.
4. **Already right, nothing to do:**
   - the registration Worker accepts `wemovetomorrow.com` and `www`;
   - Supabase's Site URL and the Google sign-in settings stay on `app.wemovetomorrow.com`;
   - email (`send.wemovetomorrow.com`) is a different name and doesn't change.

## B. The night of Friday 25th (Reviewer)

5. **The 23:10 release carries `c5-main-address`.** Check: nothing has changed on `app.wemovetomorrow.com` or on `wmt-v2.pages.dev`, because the code acts only on the main address.

## C0. First, the domain's DNS moves to Cloudflare (plan A: Friday 25 or Saturday 26 December, Muheez)

**Why:** on 24 December `wemovetomorrow.com`'s DNS was at **Netlify**, not Cloudflare (Claude 1's lookup). Cloudflare Pages can serve a bare domain only when its DNS (the zone, so the nameservers) is on Cloudflare, in the same account; `app` doesn't need that ([Cloudflare: custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/)). So the DNS moves first, **as close to two days before Sunday's change as can be**, with every record copied and `@` and `www` still pointing at the old site, so nobody notices. Part C then works as written.

**Only with Muheez's yes. Names and types may go on #830; values never.** Write values in a private note, not on the board.

**Where it stands (24 December, 18:56):** C1 to C6 are **done** (Claude 1 with Muheez): the zone is made and pending, its 18 records copied, every one DNS only, and both sets of nameservers asked directly give the same answers. **C7 is on Friday 25, late morning**, after the Reviewer's OK and Muheez's yes, and the Reviewer decides between plan A and plan B **on Sunday at 10:00**.

**The deadline, and why:** a `.com` domain's nameserver change takes **up to two days** to reach everyone. Until then some people get Netlify's answers and some Cloudflare's. With C7 on Friday late morning, that's about 48 hours before Sunday 12:00. Anyone whose answers are still Netlify's at step 10 would keep getting the old app, while the checks from other places looked fine. That's why the Reviewer decides at 10:00 on Sunday, and plan B is ready. **With the change moved to Saturday** it's about a day after C7, not two: the Reviewer's choice of plan A (26 Dec, 08:45) is that decision.

**From C4 until two days after C7, change nothing in either DNS.** If a change can't wait (a new Brevo or Resend record, say), make it **in both places, identically**, Netlify and Cloudflare, or half the world sees one version.

**If plan A can't be done in time,** use plan B: DNS stays at Netlify, and Netlify passes the main address through to our Pages site (a rewrite with status 200, not a redirect). Claude 4 writes that one on paper; skip C0 and follow the Reviewer's steps for it.

C1. **(Done.)** **The registrar is HOSTAFRICA**, managed in **DomainKing**'s panel, with Muheez as the account's owner (Claude 1, 24 Dec). Only the DNS is at Netlify. The domain shows "client transfer prohibited": that stops moving it to another registrar, not changing its nameservers. Check you can sign in to DomainKing and see **Manage Nameservers** for `wemovetomorrow.com`. That's where C7 happens, and the way back.
C2. **(Done.)** **List every record in Netlify's DNS:** for each, its **Name**, **Type**, **Value**, **TTL** and **Priority** (for MX). A screenshot of the whole list is fine, kept privately.
   - **On 24 December there were 18** (Claude 1's list on #830, names and types only). `send` has **two TXT** records (SPF and Brevo's code); copy both. The main domain has **no MX**, so don't add one.
   - Netlify shows its own records for the site as type **NETLIFY** (usually `@` and `www`). Cloudflare has no such type. They become: **`@` → A** record to Netlify's load balancer, and **`www` → CNAME** to the old site's `….netlify.app` name. Take both values from Netlify's documentation for using **external DNS** on that day (it may not be on the domain's own page under that name): its documented **load balancer A record** for `@`, and a **CNAME to the site's `….netlify.app`** for `www`. **Don't use the addresses a lookup returns today**: Netlify's own record type answers with addresses that can change.
   - Note whether **DNSSEC** is on (Netlify: the domain's **DNSSEC** section).
C3. **(Done.)** **Cloudflare** → **Add a domain** (or **Add a site**) → `wemovetomorrow.com` → **Free** plan. It's the **same account** as the `wmt-v2` Pages project (the only account on Muheez's login). On 24 December there was **no** `wemovetomorrow.com` zone yet, so it's a new one. If one appears before you start, use it; don't add a second.
   - **When Cloudflare offers extras** for the new zone (**DNSSEC**, AI-bot blocking, HTTPS and proxy settings): **leave DNSSEC off until after the address change.** Turning it on needs a DS record at DomainKing, and a mistake there makes the domain stop answering. The other settings only touch orange records, so with everything grey they don't matter in C0. On the day, Pages makes `@` orange, so someone glances at **Bot Fight Mode** and **SSL/TLS** before step 9.
   - **Two defaults came on with the zone, and the Reviewer would switch both off** (Muheez's settings): **Bot Preference Sync**, which adds Cloudflare's lines to `robots.txt`, so ours stays word for word; and **Share site and page insights**.
C4. **(Done.)** **Compare record by record.** Cloudflare imports what it finds; it often misses some. For every line of C2, the same Name, Type, Value (and Priority) must be in Cloudflare's **DNS** → **Records**:
   - **Add** what's missing, and fix what differs. **Delete only what Cloudflare added that isn't in C2.**
   - **Proxy status: DNS only (grey cloud) for every record**, `@`, `www` and `app` included. Orange would change how the old site, email signing and Pages answer.
   - **Cloudflare's import sets some to orange by itself. Check each A and CNAME one by one:** `@`, `www`, `app`, and the seven CNAMEs under `send` (`rsend.send`, `send.send`, `brevo1._domainkey.send`, `brevo2._domainkey.send`, `mail.send`, `r.mail.send`, `img.mail.send`). An orange `brevo1` or `brevo2` breaks Brevo's signing: codes may arrive for a while, then go to spam. An orange `app` changes how Pages answers for it.
   - **Count them:** as many records in Cloudflare as in C2: **18**, or **19** if Netlify's `@` became two A records (the NETLIFY two counted as their A and CNAME).
   - **Prove the copy by asking both sides, not only by reading two screens:** for every name and type, ask one of Netlify's nameservers and one of Cloudflare's two directly, and compare. Typos in values are what reading misses. Post only "same" or "differs" per name (the two NETLIFY ones by where they lead). Cloudflare's nameservers answer for a pending zone.
   - **Don't touch anything under `send`, MX, or any TXT except to copy it.** These are email (Resend, Brevo) and verifications.
C5. **(Done.)** **DNSSEC off before the change.** On 24 December it was **already off** (no DS record; DomainKing's DNSSEC page and the registry agree). Glance at DomainKing's **DNSSEC** page before C7 to be sure. If it has been turned on since, turn it off and **wait until it's gone** before C7, a few hours and up to a day: changing the nameservers with DNSSEC on can make the domain stop answering for everyone.
C6. **(Done.)** Cloudflare shows **two nameservers** for the zone (`….ns.cloudflare.com`). Note them.
C7. **Only after:** the Reviewer's OK on #830 (tonight's move checked, and **Address check → before** green, including its new check that **the old site opens through Cloudflare's answers**, run with the two nameservers from C6), then **Muheez's yes**. Friday 25 December, late morning.
   **DomainKing → `wemovetomorrow.com` → Manage Nameservers:** replace Netlify's nameservers with Cloudflare's two. Note the old ones (they're the way back).
C8. Cloudflare → the zone → **Check nameservers**. **You should see:** the zone **Active**, usually within an hour, at most a day. Cloudflare emails when it is.
C9. **Check, once Active** (and again the next morning). On #830, write only "same" or "not working", never values:
   - `wemovetomorrow.com` and `www` still open **the old app**, **with no certificate warning**. Once the DNS isn't Netlify's, Netlify renews its certificate another way; this is where a problem would show;
   - `app.wemovetomorrow.com` opens WMT, and in Cloudflare → **Workers & Pages** → `wmt-v2` → **Custom domains**, `app.wemovetomorrow.com` is still **Active**;
   - a sign-in email arrives on staging and on production (from `send.wemovetomorrow.com`). Open one in Gmail → **⋮** → **Show original**: **SPF, DKIM and DMARC all say PASS**;
   - in Brevo and in Resend, press the domain's **verify again** (or **Authenticate**) button. A "Verified" shown without it can be from before the change;
   - email to any address at the domain still arrives, if there is one;
   - the Reviewer runs **Address check → before** (part F) and it's green.
C10. **Don't delete Netlify's DNS zone or its records, and don't change them,** until after the address change. **The way back from C0:** put Netlify's nameservers back at DomainKing (C7's note). Netlify's zone answers again as before, but **not at once: going back also takes up to two days** to reach everyone, which is why Netlify's zone must stay exactly as it is.

## B2. Sign-ups open, Saturday 26 December, about 07:30 (Reviewer and Muheez)

Opening is a database setting (`season_open`), so it needs no release: `night-order-friday.md`, Saturday morning (`sign-ups-open.sql`, one made-up sign-up from start to finish, and closing them again if something is wrong). Until the address change the main address still opens the old app, which also takes sign-ups until then; part E brings those over.

## C. The address, Saturday 26 December, on Muheez's laptop, before about 18:00 Lagos (Muheez, about 20 minutes)

**Only if C0 is done:** Cloudflare shows `wemovetomorrow.com` as **Active**, with the checks in C9 passed. If not, stop here: plan B, from the Reviewer.

6. **Before the change: confirm every transfer still waiting in the old app's Admin** (done: none waiting, 26 Dec 09:05). After the address changes nobody can open it to do so.
7. **Write down what's there now. It's the way back.**
   - In Cloudflare → `wemovetomorrow.com` → **DNS** → **Records**, write down (or screenshot) the records named **`wemovetomorrow.com`** (`@`) and **`www`**: their **Type**, **Content** and **Proxy status**.
   - They're the A and CNAME to Netlify from C2, DNS only.
   - Keep the note somewhere other than Cloudflare.
8. **Don't touch any other record:** not **MX**, not anything under `send.`, not the TXT records (email, Brevo, verification), and not `app`.
9. Cloudflare → **Workers & Pages** → the project **`wmt-v2`** → **Custom domains** → **Set up a custom domain** → type **`wemovetomorrow.com`** → **Continue**.
10. Cloudflare says it will update the DNS record. **Confirm** (or **Activate domain**). It replaces the record from step 7 with one for Pages. The domain's DNS is on Cloudflare since C0, so it does this itself.
11. **You should see:** `wemovetomorrow.com` in the list, first **Initializing** or **Verifying**, then **Active**. Usually a few minutes.
12. Steps 9 to 11 again for **`www.wemovetomorrow.com`**.
13. On #830: **"The address is changed"**, with the time. Don't post any record's value.
14. **Leave Netlify as it is.** The old site may still open at its own Netlify address. Turning that off is Muheez's step after 1 January (part G).

**Check, for about 20 minutes after "The address is changed" (Claude 5):** part F's morning list, on a phone and a laptop, signed in and signed out. Muheez tries the old icon on one iPhone and one Android (part F, the last two lines).

## D. Join from the main address, and the old app's job (Muheez, right after part C's check)

15. Sign-ups are already open since Saturday (B2). If not: App → **Admin** → **Open or close sign-ups** → **Open sign-ups** → confirm.
16. **Check:** in a private window, open `wemovetomorrow.com` → **Join WMT**. You should land on `app.wemovetomorrow.com/join/2027`, with the form. Don't save a place on production.
17. **Muheez: the step the Reviewer sends you.** It turns off the old app's one job that sends notices and emails, so the people still active there stop getting reminders. Moved members' old accounts are closed, so they get none either way. The database stays up.

## E. The last run, the same day after the address change (Reviewer)

18. **The move, once more:** families empty, cutover `2026-12-26`, moved_before `2026-12-26`, running_on `2026-12-25` (the change's day, and the day before; it was `2026-12-27`/`2026-12-26` for Sunday). It brings over everyone who joined and paid in the old app up to the address change, and every transfer confirmed there since their family moved. The Reviewer rehearses it with these dates first.
    - It includes the case Claude 9 saw: someone who stopped, moved with a family, then paid again in the old app, was still `left` in v2 after the last run.
19. **After that:** a transfer that comes in is marked paid in WMT's own Admin. Nothing is confirmed in the old one again.
20. **After the last run, the owner** looks in Payments for anyone who joined here before the address changed and also paid in the old app. The move kept their v2 free days, because one membership was already running (`migration_records` step 10). Mark them paid from that payment. (Claude 4. With the admin limits live, Payments and marking someone paid are the owner's.)

## F. The test list (Claude 5)

**From GitHub first:** Actions → **Address check** → Run workflow. **`before` on the day, before the change** (green at 07:45 UTC on 26 December), after Friday's release (the main address still opens the old app; it also notes the email and signing records' fingerprints). Brevo's records went in on 24 December, so a `before` from then on is fine to compare with. **Before C7 only:** put the new zone's two nameservers (C6) in **new_nameservers**, with a space between; `before` then also opens the old site, with its certificate, at the addresses those nameservers give for `@` and `www`. C7 waits for that to be green. `after` prints when the `before` it compares with was made. `after` once the address has moved: every page and address in the first two tables below, the certificate, and the email records the same as `before`. It only reads, and prints no record's value. What it can't do is below it: phones, the WhatsApp preview, signing in, a code email. A rehearsal on a builder's machine: `scripts/go-live/address-check-local.mjs`.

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
| `/about/`, `/how-it-works/`, `/rules/`, `/privacy/`, `/terms/` (the old site's, with the slash) | The same page (the address may keep its slash; Address check → after counts it the same) |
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
| The old app left open from before the change, then come back to it | Within the hour, or on coming back, the new pages load by themselves |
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
    - **Netlify's old DNS zone** for `wemovetomorrow.com` (C10) can go then too, once the Reviewer says the way back isn't needed.

## If it goes wrong: putting it back (Muheez, 5 minutes)

21. Cloudflare → **Workers & Pages** → `wmt-v2` → **Custom domains** → the **⋯** next to `wemovetomorrow.com` → **Remove domain**. The same for `www`.
22. Cloudflare → `wemovetomorrow.com` → **DNS** → **Records**: put back the two records from step 7, exactly as written down.
    - **Only if the nameservers themselves must go back** (C0 went wrong, not the address step): put Netlify's nameservers back at the registrar, as in C10. That brings back every record as it was before C0.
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
