# WMT without a connection: the plan

From the offline-first proposal Muheez sent on 22 Dec, checked against `main` at `bbd9c19`. **The principle we adopt:** a member can keep her commitments without a connection; the app remembers her work, says what is still waiting, and settles it fairly when the connection returns.

## Where we are

| | Today |
|---|---|
| The app's own files open offline | Yes (service worker) |
| Ticks and journal entries wait and send later | Yes, in `localStorage` (`src/lib/ticks.ts`, `src/lib/journal.ts`) |
| The phone can't store a tick (storage full or blocked) | **Says nothing.** Audit 2, High: TICK-STORAGE |
| Opening Today with no connection | **No.** The sign-in shows "Reconnecting", and the day is only read from the server |
| A tick made before the lock but sent later | Counts if it arrives within **2 hours** of the lock (AUD-01), or if the day was reopened with "I slept off" |

TODAY-FAST (#678) already cuts the opening from 20 requests to one before the first tick. That one read is also the natural thing to keep on the phone.

## Order

**Before launch: nothing she taps is lost without her knowing**
1. TICK-STORAGE (Claude 1): a tick that couldn't be stored or sent says so.
2. NO-SELF-RELOAD (Reviewer, #690).

**Release 1, January: Today works offline.** Starts after the launch fixes. Each step ships on its own.
1. **OFFLINE-1, the store.** IndexedDB, kept apart by member and Space. The tick or entry and its waiting send are written in one transaction. Moves the two `localStorage` queues over without losing what is in them.
2. **OFFLINE-2, opening.** The last Today, Space and profile are kept on the phone and shown at once. A saved sign-in that can't be refreshed opens Today instead of "Reconnecting", for a limited number of days.
3. **OFFLINE-3, what's waiting.** One quiet line: "Saved on this phone. 3 waiting to send." It names anything refused, and why.
4. **OFFLINE-4, late sends.** The rule below, with every knock-on effect corrected once: the %, missed day, streak, coins, XP, belt, family %, donation.
5. **OFFLINE-5, signing out.** Warns about unsent work, then removes that member's data from the phone.

**Release 2:** the next 7 days, goals, history, prayer times, the Qur'an text and memorising.
**Release 3:** voice notes, queued posts and nudges, managing downloads.

**Never offline:** first sign-in, payments, refunds, spending coins, donations, joining a Space, admin approvals, deleting an account.

## Decision for Muheez, before OFFLINE-4

A phone can't prove when something was ticked: its clock can be changed. So a late send is a matter of trust, and it touches money. **Reviewer's proposal, not agreed yet:**

| It reaches us | What happens |
|---|---|
| Within 2 hours of the lock | Counts, as today |
| Within 24 hours | Counts if she had opened that day while connected. At most twice a month |
| 24 to 72 hours | An admin decides |
| Later | Kept in her own history; the result doesn't change |

## Where we differ from the proposal

- **No fixed estimate in days.** Each step gets its own PR and is measured.
- **The 10,000 random operations, 100 restarts and 7-day test** apply to the sending part and Release 1. Small screens don't wait for them.
- **Encryption on the phone** protects little when the key sits on the same phone. Keeping less, separating members and clearing on sign-out matter more. Excused days, journal text and money are never kept on a device marked as shared.
- **Background sync** isn't available on iPhones, so sending when the app is opened is the main path everywhere.
