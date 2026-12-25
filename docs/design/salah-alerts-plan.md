# Salah alerts: one-page plan (Claude 4, 25 Dec)

For the Reviewer, then Muheez. No code until it's agreed.

## What Muheez decided (#830)
- On from the start for everyone who gets notifications. Off in one tap.
- Ask once for the place and the calculation method.
- Fajr comes through quiet hours.
- No alert on excused days, and none for a prayer already ticked.
- "No signal": I read this as nothing about the alerts reaching anyone else. Family and admins never learn whether she gets alerts, has them off, or ignored one. **Question:** is that what it means, or is it about sound (no adhan, the phone's ordinary tone)?

## What she sees
- **One alert per prayer, at its time:** "Dhuhr: 12:58" with body "Tap to tick it on Today." It opens `/today`. On a Friday it says "Jumu'ah or Dhuhr". No reward words and no streak.
- **The ask, once:** on Today, the first time alerts would start, a card says "Salah alerts are on. Where are you, so the times are right?" with *Use my location* · *Type a city* · *Turn off*. The method shows under it ("Muslim World League · Change") and opens the method list we already have. Whatever she picks is saved and the card never shows again. If she closes it without picking, Lagos times are not guessed: no alerts are sent until she has a place.
- **Off in one tap:**
  - Settings › Notifications has "Salah alerts" with one switch.
  - Every alert has an action button, "Turn off salah alerts" (Web Push action; where a browser has no actions, the alert opens a page that does it in one tap).
  - One switch for all five prayers. Choosing prayers one by one could come later if asked.

## How it works
1. **Times are worked out on our side, from the same source as Today**, so the alert and the arc always agree.
   - Aladhan, by her rounded position (`prayer_locations`) or her city and method (`profiles`).
   - Fetched by the `notify` Worker, once per place, method and day.
   - Kept in a cache table, `private.prayer_days (place_key, method, day, tz, fajr … isha)`. The cache is keyed by place, never by member, so one fetch serves everyone in Lagos on MWL.
   - If Aladhan is down, the last day's times for that place are used, as Today does, and marked stale. If there are none, nothing is sent; we don't guess.
2. **Queued a day ahead.** Once a day per member (just after her local midnight), the Worker queues her five alerts for the day through `private.queue_notification`, with `send_after` set to each prayer's time.
   - The existing every-minute sender delivers them.
   - Each has the dedupe key `salah:<day>:<prayer>`, so a rerun never sends twice.
   - A new kind, `salah`, is added to the `kind` check.
3. **Checked again just before sending.** Things can change after the alerts are queued. At send time a guard drops the alert, silently, with no row anyone else can read, if:
   - she has ticked that prayer;
   - she is on an excused day (`private.is_excused`);
   - she turned salah alerts off;
   - she is paused, has left, or her membership has lapsed.
4. **Quiet hours:**
   - Fajr is sent at its time even inside the Space's quiet hours (urgent = true for Fajr only).
   - Isha inside quiet hours is not moved to the morning. It's dropped, because a late Isha alert at 07:00 would be wrong.
   - Dhuhr, Asr and Maghrib never fall in normal quiet hours. If a Space sets odd hours, the same rule applies: dropped, never delayed.
5. **Who gets it:** `profiles.push_enabled` and a push subscription, as for every reminder. A new column, `profiles.salah_alerts boolean not null default true`, is her own switch. Only she can update it.

## Privacy
- `salah_alerts` goes on `profiles`, which Space members can read. **Question:** move it to her own table so nobody can tell it's off? I'd do that, using the `prayer_locations` pattern: her row only, written through one function.
- Dropped alerts leave no trace that others can read. The table `private.prayer_days` holds places, never people.

## Cost and limits
- One Aladhan call per place, method and day. With rounded positions and a few cities, that's tens of calls a day.
- Notification rows go up by about 5 per member per day. They're pruned like other notifications (`a06_prune`).
- The Worker cron stays at one (the every-minute sender). The daily queueing runs from it, so no new cron is needed.

## Tests
- pgTAP:
  - the five alerts are queued at the right times for a fixed place;
  - an excused day, a ticked prayer and the switch off each give no send;
  - Fajr goes through quiet hours; Isha in quiet hours is dropped;
  - the dedupe key holds under a rerun;
  - nobody else can read her switch.
- Worker unit tests: the cache, a stale fallback, no place means no queue, Friday wording.
- Browser test: the one-time card, and that one tap turns the alerts off, in Dawn and Dusk at 390.

## Order
1. The words and a picture of the card and the alert, for Muheez.
2. Migration and guard, with pgTAP.
3. Worker fetch and cache.
4. The Today card and the Settings switch.
5. Pictures, then a draft PR.
