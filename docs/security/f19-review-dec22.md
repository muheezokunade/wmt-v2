# F-19 review, part 2: functions added or changed from 17 to 22 December

Reviewed on 22 Dec 2026 by Claude 5 (SECURITY-NEW, #27). It follows [f19-review.md](f19-review.md), which covers functions up to 17 December.

**What was read**
- Every function created or patched in a migration merged to `main` from 17 December on (64 migration files).
- The migrations in the open pull requests on 22 December (15 files, from #668, #677, #688, #693, #694, #699, #701, #714, #722, #723, #724, #726, #729, #732, #735 and #736).

That is 256 functions in all, 218 of them `SECURITY DEFINER`.

**How**
- All of `main`'s migrations, then the open ones, were applied in name order to a throwaway local Postgres 16. Nothing ran on staging or production.
- For each function, the database itself was asked:
  - whether it runs as definer;
  - whether its `search_path` is fixed;
  - whether `anon` and `authenticated` can run it (`has_function_privilege`).
- Then each one a member or a visitor can run was read: who it checks, and whether a row it is given is tied to the Space it acts on.

## Results

| Question | Answer |
|---|---|
| `SECURITY DEFINER` without a fixed `search_path` | **None.** All 218 set `search_path = ''`. |
| Worker-only functions (claims, payment results, payouts, uploads, WhatsApp) that a member or visitor can run | **None.** |
| Definer functions a member can run | 109. Each checks the caller before it reads or writes; see below. |
| Definer functions a visitor (`anon`) can run | 8, all on purpose: `season_open`, `invite_status`, `store_catalogue`, `store_order`, `next_event`, `public_events`, `event_page` and `event_going`. Each is already on the allow-list in `f19_anon_execute.test.sql`. |
| `private` functions a member can run | 4, all yes/no answers about the caller: `is_platform_operator`, `is_platform_staff`, `family_sees_day` and `event_scenes_ok`. None writes. |

**How the 109 check the caller and the Space**
- **The member's own data** (Today, goals, ticks, slept off, pauses, action changes, WhatsApp, prayer place, saved posts, export):
  - They read the caller from the session (`private.current_user_id()`), and refuse a signed-out caller.
  - If they take a Space, they require `is_member(p_space)`.
  - If they take a row (a task, an item, a request, a file, a redemption), they find it by its id **and** `owner_id`/`user_id = caller`, then use that row's Space.
  - A file handed in must belong to the caller and to the same Space as the item it's for: `submit_miss_item`, `request_pause` and `request_action_change`.
  - A plan chosen must belong to the same Space (`choose_next_plan`).
- **Admin actions** (deactivate and reactivate, pauses, missed-day undo, decisions on requests, the shop, events, sign-ups, store orders):
  - They require `require_admin` or `has_role(…, '{owner,admin}')` for the Space.
  - The target member must be in that Space, and a row id is checked against the Space it was read from.
  - `review_miss_item`, `decide_redemption` and `undo_missed_day` refuse an admin's own item, request or day.
- **Owner only** (owner settings, invites, plans, feature switches, marking a payment paid): `has_role(p_space, '{owner}')`, which, like the admin check, needs the second sign-in step (`mfa_verified`).
- **Platform** (`platform_*`, `set_season_open`, payouts):
  - `is_platform_operator()` (WMT's owner, with the second sign-in step) or `is_platform_staff(…)`.
  - The platform pause and open refuse WMT itself.
  - `prepare_payout` refuses a payout to a Space the caller owns.
- **The visitor functions** say only what a public page needs:
  - `store_order` finds an order by its 128-bit code and returns no buyer details.
  - `event_going` returns a count and four initials.
  - `invite_status` returns whether a link works and the group's name.
  - `season_open` returns yes or no.

## Findings

Nothing that lets a member reach another member's data, another Space, money or a role. Two small ones, both low risk, are left as they are, because fixing them would change a rule:

| ID | Function | What it allows | Suggested |
|---|---|---|---|
| F19-N1 | `undo_missed_day` | It checks that the target has **any** membership in the Space, not an active one, so an admin can still undo a missed day for someone who has left. The admin needs to be an admin of that same Space, and it's logged. | Require `status = 'active'` only if the Reviewer wants it. A former member's record may be the very thing an admin needs to correct. |
| F19-N2 | `set_action_target`, `set_action_time` | A member who has left a Space can still change the target or time of their own actions there. It's only their own data, and nothing counts once they've left. | Leave it, or add `is_member(v_task.space_id)` with a test. |

**Also checked:** the same migration file appears in two open PRs in four places: #722 and #736, #729 and #736, #677 and #701, and #688 and #740. Each pair is the same file (stacked PRs), so merging both doesn't clash.

## Guards already in CI that keep this true
- `00_guards.test.sql`: every `SECURITY DEFINER` function sets its `search_path`.
- `f19_anon_execute.test.sql`: `anon` can run no definer function except the allow-list.
- `scripts/security/definer-inventory.py` and the F-19 review check: a new member-callable definer function has to be classed in the inventory.

## Added 23 December (HIDE, `20270222470000`)

| Function | How it checks the caller |
|---|---|
| `moderate_message` | Finds the row by its id and uses that row's Space. Owner or admin (with the second sign-in step), or a moderator. For anything only a family sees, a moderator needs a report from that family first. Nobody can bring back their own, unless they hid it. Logged. |
| `hidden_messages` | Owner, admin or moderator of the Space, and the same rule for what only a family sees. |
| `report_family_message` | An active member of that message's family. Not their own message. |
| `moderate_community_post` | Now goes through `moderate_message`, so a moderator can't hide a family's post that nobody reported. |
| `private.may_hear_family_note` | A yes or no about the caller, for the files policy: in that family, or looking at an open report of it. |

## Added 23 December (HIDE-ALL, `20270222480000`)

| Function | How it checks the caller |
|---|---|
| `recent_posts` | Owner or admin of the Space, with the second sign-in step. One count, and zero until there are 10 or more, so one anonymous post isn't given away. |
| `hide_recent_posts` | The same. Not for oneself. Refused under 10. Only that person's posts and comments in that Space from the last 24 hours, each logged. |
| `show_recent_posts` | The same. Not for oneself. Only what that press hid, for that person, in that Space. Logged. |

## Added 23 December (HOURLY-LIMIT `20270222500000`, PAIR-ENDED `20270222510000`)

| Function | How it checks the caller |
|---|---|
| `private.hourly_limit` | A trigger on posts, comments and family messages; nobody can call it. It counts only what the signed-in person wrote, in that group. |
| `set_member_gender` | As before: owner or admin. It now also tells the two people whose pair ended, with no reason and no name. |

## Added for Friday 25 December (REFUND-TOLD `20270222640000`)

| Function | How it checks the caller |
|---|---|
| `private.refund_told` | A trigger on the audit log, for a processed refund only; nobody can call it. It tells the payment's own member, once. |
| `private.refund_over` | A trigger on subscriptions; nobody can call it. It only empties `refunded_kobo`. |
| `claim_renewals` | As before: service role only. It no longer sends "Your membership is due" straight after a full refund. |

## Added for Friday 25 December (REFUND-ALERT `20270222590000`)

| Function | How it checks the caller |
|---|---|
| `private.refund_alert` | A trigger on the audit log, for a payment to be refunded by hand only; nobody can call it. It tells the owner and admins of that group, once each, with no name and no amount. |
