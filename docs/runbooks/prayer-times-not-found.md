# Prayer times "not found": one check on staging before Monday 4 January

PLACE-NOT-FOUND (Reviewer, #830 29 Dec 16:12 and 17:03). When the prayer-times service (Aladhan) answers a 400 or a 404, or answers with no timings, the app takes it that the member's city doesn't exist:
- Today says "We can't find prayer times for {city}. Check your city in Settings." and shows no Salah alerts card.
- Notifications says "We can't find prayer times for {city}, so no alerts can come. Check your city above, or use your location."

Anything else (offline, slow, a 5xx, a 401 or 403) keeps the usual "Prayer times couldn't load" line. A place from "Use my location" always keeps the usual line, because it has no city to correct.

None of us could reach api.aladhan.com when this was built, so what it really answers for an unknown city wasn't seen.

**The check (Reviewer, on staging, before 4 January):** on staging, in You → Settings → Prayer times, type a made-up city (for example "Zzqxville", Nigeria), save, then open Today. Expected: "We can't find prayer times for Zzqxville. Check your city in Settings." If Today shows prayer times instead, Aladhan answered with some other place's times and this rule never applies: say so on #830. Put your real city back afterwards.
