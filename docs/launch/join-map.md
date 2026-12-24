# The join, step by step: what can refuse it

From `c4-launch` `43715d8d`, read from the database as it is built, not only the files (`pg_get_functiondef`). Each step lists what in the database or the Worker can say no, and what the person then reads. "Silent" means they're told nothing.

| # | Step | What can refuse it | What they read |
|---|---|---|---|
| 1 | **Join page: save a place** (`register_website_season`, through the registration Worker) | **30 tries a minute from one internet address in production** (Worker limit; 8 on staging). There is **no Turnstile** on the Join page or event sign-ups, so this limit is the only guard against a script | "Too many attempts. Wait a minute and try again." |
| | | Sign-ups closed: `season_unavailable` | "Sign-ups aren’t open right now." |
| | | A name of 1 to 80 letters, a real email, a WhatsApp number starting `+`, and 1 to 10 focuses from the list (`invalid_registration`) | The form marks the field |
| | | **The same email again: the second is ignored** (`on conflict do nothing`) | **Silent:** a corrected WhatsApp number or name is lost |
| 2 | **A friend's code in the link** | Not a real code in WMT | **Silent:** dropped, and they join without it |
| 3 | **Sign in** (Supabase Auth) | **About 100 code emails a day** (EMAIL-LIMIT) | No code arrives. The admin home warns at 70, and Google still works |
| 4 | **Join WMT** (`join_open_season` → `join_membership`) | Being deleted: `deletion_requested` | "This account is being deleted, so it can’t join." |
| | | Sign-ups closed meanwhile: `season_unavailable` | "Sign-ups aren’t open right now." |
| | | **Signed in with a different email from the Join page:** `place_needed` | "First, save your place on the Join page with this email…" |
| | | On hold or removed: `deactivated`, `removed` | "Your membership is on hold. Ask an admin to bring you back." |
| | | WMT full or its plan ended: `space_full`, `space_plan_ended` | Can't happen: WMT is exempt from group plans |
| | | Already a member: none (`already`) | Goes straight on |
| | | **The Join page's name already taken** (`168000` with `350000`) | Can't refuse since Claude 7's fix: the welcome asks for a name |
| 5 | **Welcome 1: name, Brother or Sister, 18+, time zone** | **Name taken** (`168000`) | "That name is taken. Please choose another, for example by adding your surname." |
| | | Name of 1 to 40 letters (the box stops at 40) | Can't happen from the box |
| | | Brother or Sister already set by an admin: `gender_set_by_admin` | The step hides the choice then, so it can't happen |
| | | Time zone changed in the last 30 days: `too_soon` | Can't happen for someone new |
| 6 | **Welcome 2 to 4: focus, blockers, plan** (`save_onboarding`) | At most 12 focuses and 8 blockers | Can't happen: the lists are shorter |
| 7 | **The rules** (`accept_covenant`) | None for a member | |
| | | RULES-FIRST: nothing counts until they're accepted, and days count from the next one | Today says "You start tomorrow" |
| 8 | **Family can see my day** (`give_family_consent`) | None for a member | |
| 9 | **Finish** (`complete_onboarding`) | A step skipped: `name_needed`, `gender_needed`, `adult_needed`, `covenant_needed`, `consent_needed` | "Tell us your first name first." and so on, one for each |
| 10 | **First tick** (`set_task_done`) | **After 11pm**, the day is closed: `day_locked` | "The day closed again at 11pm, so that tick didn’t count." |
| | | A day not started yet: `day_not_started` | The tick is dropped, and the app says it didn't count |
| | | Something overdue: `ticking_blocked` | "Something else is overdue, so ticking is paused until it’s done." |
| | | Group paused: `space_paused` | "This group is paused, so nothing can change until it’s back." |
| | | The first tick starts the 10 free days (`start_trial`): never refuses | |

**Unique values on the way:** `memberships (user_id, space_id)` is handled as "already". `website_registrations (space_id, season, email)` is silent, as in step 1. `task_days (mutation_id)` is the same tick sent twice. `private.profile_names (key)` is the taken name, handled in steps 4 and 5. No other unique value or check on these tables can refuse a newcomer.
