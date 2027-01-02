# F-19 review: who can write money, roles and membership

Reviewed on 13 Dec 2026 against main at 79e1031. This goes beyond the inventory in [f19-definer-inventory.md](f19-definer-inventory.md), which only lists the functions. Here each one was read and checked.

Two questions:

1. Do the Tier 1 and Tier 2 SECURITY DEFINER functions that a signed-in member can call (money, coins, roles, membership) check the caller's Space and role before they write?
2. For each Worker path that uses the service-role key, what does it trust from the request?

Every issue below was reproduced on a throwaway local database inside `begin … rollback`, using made-up users only. Each one gets its own fix PR with a test titled after its ID.

## Issues

| ID | Function | What a member can do | Fix |
|---|---|---|---|
| F19-R1 | `join_space` | An admin creates an invite with `role = 'admin'`, and whoever joins with it becomes an admin. That gets around the owner-only rule in `set_member_role` (A-07). Promoting someone to admin also ends their fee. | Grant the invite's role only if an owner made the invite. Otherwise grant `member`. |
| F19-R2 | `vote_pardon` | A reviewer who has left the Space, or was removed from it, can still vote. Their vote can grant a pardon, which pays the stand-in 15 coins and re-closes the missed day. The panel count includes them too. | Count and accept only reviewers who are still active members. |
| F19-R3 | `nudge_family_member` | A member who has left the Space, or was removed from it, can still nudge their old family. That sends a notification and can earn them XP in that Space. | Require `is_member(p_space)`. |
| F19-R4 | `set_member_gender` | An admin of Space A can end the target's buddy pairs in every other Space, and the audit rows written in those Spaces show the A admin. This needs a member who is in both Spaces. | End only the pairs in `p_space`. |
| F19-R5 | `feature_enabled` / `set_feature_flag` | When the team pauses `payments_checkout` or `file_uploads` for all Spaces, an owner can switch it back on for their own Space. This was a deliberate choice in F-13 ([deployment-safety.md](../runbooks/deployment-safety.md)), but it weakens the kill switch in the incident plan (F-21, #380). | Waits on a decision: a platform pause wins, and a Space can only turn things off. |
| F19-R6 | grants on `public.membership_exits` | The `authenticated` role can `TRUNCATE` this table, a grant left over from Supabase's defaults. Row-level security does not stop a TRUNCATE. PostgREST can't send one, so it isn't reachable today. | Revoke everything but `select` from `authenticated`. |

Root cause of R2 and R3: when a membership becomes `left` or `removed`, nothing closes the rows that depend on it (`pardon_reviewers`, `buddy_family_members`, `buddy_pairs`). The fixes check membership where it matters rather than adding a cleanup trigger, because a trigger would also change what admins see.

## 1. Member-callable functions in Tier 1 and Tier 2

All of them run with `search_path = ''`. Members can execute them and `anon` can't (checked live with `has_function_privilege`). None writes before its checks.

When a function takes a row id, it reads the Space from the row. When it takes both a Space and a row id, it filters the row on `space_id = p_space`. So a mismatched pair can't steer any of them into another Space.

| Function | Space check | Role check | Verdict |
|---|---|---|---|
| `admin_mark_membership_paid` | p_space; the target is active there, row locked | owner | OK |
| `cancel_membership` | `is_member` | own subscription | OK |
| `my_double_payments` | own rows only | read only: ids of the caller's own payments flagged as paid twice | OK |
| `my_free_days` | own rows only; null for anyone not an active member | read only: the caller's own free days before their first check-in | OK |
| `decide_extension` | from the row | owner | OK (an owner can decide their own request) |
| `nudge_family_member` | `shares_family`, or (SOLO, 920000) the caller's current buddy (`is_current_buddy`), same limits; a buddy outside the family is stored without one | none | R3 |
| `save_money_entry`, `save_money_goal`, `save_money_month`, `set_money_budget_item` | `can_use_money`; own rows only | none | OK |
| `add_free_day`, `remove_free_day`, `create_season` | p_space | owner or admin | OK |
| `admin_settle_membership_exit` | p_space, and the update filters on it | admin; owner to waive | OK |
| `book_pause`, `give_family_consent` | `is_member` | self (`book_pause` is revoked from members since PAUSE-REQUEST) | OK |
| `request_pause`, `cancel_pause_request` (PAUSE-REQUEST) | `is_member`; cancel reads the Space from the row and the caller must own it | self; own actions only (checked against her tasks), own photo only, one pause at a time; cancel only while waiting or before it starts | OK |
| `cancel_booked_pause`, `discard_pause_photo` (PAUSE-FOLLOWUPS) | from the row; the caller must own it | self; only a pause not started and not from a request, only her own unused pause photo; the cancel is audited | OK |
| `decide_pause_request`, `admin_create_pause` (PAUSE-REQUEST) | from the row; p_space, and the member must be active there | owner or admin; a full pause made from 1 January 2027 doesn't move the fee date (PAUSE-FEE, 996000), the free days still wait; audited | OK |
| `admin_end_pause` (END-PAUSE, c591) | from the request row | owner or admin of its Space (`require_admin`); reason of 10 to 500 characters; only an approved pause that can still be ended, by the member's own today; under `lock_pauses` and the row lock; only the app's own steps (`pauses_move_fee`, `pauses_cancel_request`, `close_member_day`); audited, member told | OK |
| `admin_end_pause_preview` (END-PAUSE) | from the request row | owner or admin of its Space; runs each way inside a block it always undoes, so nothing it does stays; under `lock_pauses` | OK |
| `admin_member_ticks` (END-PAUSE) | `p_space`, `p_member` | owner or admin of `p_space`; the member must be in it; returns two counts only, no action names | OK |
| `request_action_change`, `cancel_action_request` (CHANGE-REQUEST) | the task's Space; `is_member`; cancel reads the Space from the row and the caller must own it | self; own goal actions only (not built-in prayers, not ended), own photo only, one waiting request per action, refused in the month-end window; changes nothing until approved | OK |
| `decide_action_request` (CHANGE-REQUEST) | from the row | owner or admin; applies from the member's next day on the existing versioning; refuses if the action changed since; audited | OK |
| `discard_pause_photo` (CHANGE-REQUEST's version, replacing PAUSE-FOLLOWUPS') | from the row; the caller must own it | self; only the caller's own pause photo that neither a pause request nor a change request uses | OK |
| `set_task_done` (SYNC-LATER, 27 Dec) | the task's own `space_id`; the task must be the caller's own | self only. A tick made before a day's lock counts if it reaches us within 14 days (the lock trigger), when the phone sends its own clock (part B: when the phone sends its own clock, `p_phone_now`, and it is more than 5 minutes off, the tick's time is moved by the difference; 14 days either way); one made after the lock is refused. When late ticks turn the caller's own missed day round, the days it blocked are put right through `private.follow_blocked` (what "Undo a missed day" runs), audited with no actor, and the member and buddy get the same two notices. It can't touch anyone else's day except one that was missed only because of this caller's own day | OK |
| `undo_missed_day`, `missed_days_for_admin` (UNDO-MISS; SYNC-LATER part B adds late ticks: first name, day, count, made and arrived times, 90 days, admins only) | `p_space`; the member must belong to it | owner or admin (`require_admin`); never the admin's own day, chosen or followed; 31 days back; only a missed day with no open pardon; every day audited. The reason is only in the audit log, never in the member's rows or download. The list gives first names, day, score and reason to admins only | OK |
| `missed_day_page` (MISSED-DAY-PAGE) | `p_space`, `p_day`; `p_member`, who must belong to it | the member for their own day, or an owner or admin (`has_role`, second step included) for a member's day that is missed now; anyone else, and any other day, gets the same empty answer. One day at a time, from that day's actions (`tasks_on`). What only the member may see is only in their own answer. Each admin's view is audited: who, whose and which day | OK |
| `deactivate_member`, `reactivate_member` (DEACTIVATE) | `p_space`; the member must belong to it, and the family too | the owner only since OWNER-ONLY (`require_owner`, 800000), never oneself or the owner; refused while a payment is going through or after they cancelled; a reason, audited both ways. A direct API change to or from `deactivated` is refused by a trigger | OK |
| `member_whatsapp` (OWNER-ONLY, 800000) | `p_space`; `p_user`, who must belong to it | owner or admin (`require_admin`); one member's confirmed WhatsApp number. An admin can show 20 in 24 hours (counted under an advisory lock); every look, the owner's too, is written to `audit_log` without the number. Moderators and members are refused | OK |
| `my_deactivated_spaces` (DEACTIVATE) | none | self; only the id, address and name of groups the caller is deactivated in | OK |
| `clear_missed_items` (CLEAR-OWED) | `p_space`, `p_member`, `p_day`: only items of that Space, member and day | owner or admin (`require_admin`); never an item the admin owes themself; only items still owed; rows locked first; each audited with who | OK |
| `set_member_solo` (SOLO, 920000) | `p_space`; the member must be active there | owner or admin (`require_admin`); out of their family from tomorrow, buddy pairs kept without a family, support links ended; undoing it only clears the mark; audited both ways | OK |
| `pair_buddies` (SOLO, 920000) | `p_space`; both must be active there, in a family or solo | owner or admin (`require_admin`); same gender, known; one buddy each across the group under an advisory lock; a pair with anyone not in `p_was` is refused (`pair_changed`), never ended unseen; family_id only when both share one; audited | OK |
| `move_family_member` (SOLO's version, 920000: `p_keep_pair`) | the target family's Space; the member must be active there | owner or admin (`require_admin`); as before, but a kept pair stays with no family and its support links end; joining a family ends solo; audited with `kept_pair` | OK |
| `end_support_plan` | from the row | owner or admin | OK |
| `handle_problem_report`, `moderate_community_post`, `revoke_certificate`, `review_miss_item` | from the row | owner or admin (moderator for posts) | OK |
| `moderate_message` | from the row | owner or admin; moderator for posts and comments, and for what only a family sees once it is reported | OK (details in [part 2](f19-review-dec22.md)) |
| `recent_posts`, `hide_recent_posts`, `show_recent_posts` | `p_space`, `p_user`, `p_set`: only that person's posts in that Space | owner or admin; never one's own | OK (details in [part 2](f19-review-dec22.md)) |
| `join_space` | the invite's Space; refuses `removed` | none on the granted role | R1 |
| `request_account_deletion`, `set_my_time_zone` | none needed | self | OK |
| `request_extension` | from the item; caller owns it | self | OK (no membership check, low) |
| `request_move` (MG-04) | `is_member`, and only the WMT Space (the old app's); own request only, one open at a time | self | OK |
| `reply_community_post` (ANON-COMMENTS) | `p_post`: one the caller may read; `p_id`, `p_parent`, `p_body`, `p_anonymous` | any active member who may read the post; a `p_id` that is somebody else's changes nothing; a name can come off one's own, never back on | OK: no reader says who wrote one without a name, the owner included |
| `private.tell_nameless`, `private.untell_named` (ANON-COMMENTS) | the post's row, passed in by `reply_community_post` or the comments' trigger after their checks | nobody can call them: revoked from public, anon and authenticated | OK: they write only the post author's own notifications, and the nameless one says nothing about who |
| `delete_my_community_post`, `delete_my_community_reply` (DELETE-MY-POST) | from the row; the caller is an active member there | the author only, the same answer as for a missing post to anyone else (an unnamed post's author is never revealed) | OK |
| `delete_voice_note` | from the row; the caller is an active member there | the note's author; owner or admin for a note the Space can hear. Only the two missed-day kinds | OK |
| `submit_miss_item_whatsapp` (D-05c) | from the item; the caller is an active member there, and the Space's `miss_notes_whatsapp` switch | self; own open voice note only, never a donation | OK |
| `request_pardon` | `is_member`; the target is the caller's buddy | none | OK |
| `my_share_cards` (CARD-02) | `is_member`; every read filters on p_space | self; the family's figures only from members who share their days, giving as one total from at least three givers | OK |
| `save_year_goals` (CARD-02) | `is_member` (the `more_share_cards` flag now holds back only the card) | self; own list only | OK |
| `why_paused` (MT-05) | why WMT paused a Space | that Space's active owner only; null for anyone else | OK |
| `platform_spaces`, `platform_pause_space`, `platform_open_space`, `platform_charging` (MT-05) | every Space's owner, counts, price and status; pauses or opens one; allows or refuses its price | `private.is_platform_operator()`: WMT's owner at aal2, while the `platform_console` flag is on; never WMT itself | OK |
| `owner_settings`, `save_owner_settings`, `make_space_invite`, `stop_space_invite` (MT-02) | one Space's settings, name, asked price and invite links | `private.assert_owner_settings`: that Space's owner at aal2, while the `owner_settings` flag is on | OK |
| `create_space` (MT-01) | makes the Space; nothing in an existing one | any signed-in person while the `create_space` flag is on; up to 3 each, always free until the platform allows a price | OK |
| `redeem_reward`, `cancel_redemption` (G-05) | from the reward or the redemption; `is_member` to redeem, and the shop must be open | self; price, stock, belt and one a month checked under the reward's and the balance's locks | OK |
| `decide_redemption`, `save_shop_reward` (G-05) | from the row; p_space, and the update filters on it | owner or admin; never their own request | OK |
| `use_slept_off` (D-21) | `is_member` and the Space's `slept_off` switch | self; own missed day only, once a month (unique constraint) | OK |
| `weekly_review`, `save_weekly_review` (G-WR) | `is_member` and the Space's `weekly_review` switch | self; own goals' aims only, only the week that's open, 25 XP once a week (ledger key) | OK |
| `save_prayer_location`, `clear_prayer_location` (SALAH-LOC) | none: the caller's own row only | self; position rounded to 2 decimals in the function as well as on the phone; members can only read the table (no table-wide write or truncate) | OK |
| `set_feature_flag` | p_space | owner | R5 |
| `space_plan` (MT-04) | p_space | owner or admin of it, or a platform operator (an owner of the WMT Space at aal2) | OK |
| `payout_balance` (MT-03) | p_space | its owner, or platform staff (an owner or admin of the WMT Space at aal2) | OK |
| `prepare_payout`, `decide_payout` (MT-03) | p_space, or from the payout | platform staff; whoever prepared it can't approve it | OK |
| `save_member_plans` (PLANS-01) | p_space | its owner; writes only that Space's 3, 6 and 12-month plans, audited | OK |
| `choose_next_plan` (PLANS-01) | p_space; the caller's own subscription, and a plan of that Space | the member herself; the flag must be on; longer only | OK |
| `membership_plans`, `member_plan_history` (PLANS-01) | p_space | a member reads the Space's plans and her own; the history needs an owner or admin | OK |
| `admin_membership_due` (PLANS-01) | p_space; the member's subscription there | an owner or admin; read only (what Mark paid would record) | OK |
| `admin_sign_in_codes` (EMAIL-LIMIT) | p_space for who may ask; the answer is one count for the whole app | owner or admin; read only, a number and never who | OK |
| `platform_set_space_plan`, `platform_save_plan` (MT-04) | p_space must exist; plans belong to no Space | platform operator | OK |
| `save_store_product`, `save_store_delivery` (G-05b) | p_space, and the product must be in it | `private.store_admin_only`: owner or admin of the WMT Space at aal2 | OK |
| `move_store_order` (G-05b) | from the order | the same; one step forward at a time, never to paid or refunded | OK |
| `set_member_gender` | p_space for the change; not for the pairs it ends | owner or admin | R4 |
| `set_member_role` | p_space; the target is active, row locked | owner; never to or from owner | OK |
| `can_deactivate_members` (NAMED-DEACTIVATE) | p_space; the caller's own role there | answers yes to the owner, or an active admin the owner named; `deactivate_member` asks it | OK |
| `my_adhkaar` (ADHKAAR-PEOPLE) | p_space; the caller's own row only | answers yes to an active member the owner named to check the adhkaar | OK |
| `set_fee_free` (NO-FEE, 930000) | p_space; the target is active there, row locked after A-05's lock | owner (second step); never an owner or admin; never while a payment is on its way | OK |
| `set_pardon_reviewer`, `start_support_plan` | p_space; the people involved are active there | owner or admin | OK |
| `vote_pardon` | from the request | an active panel row; no membership check | R2 |
| `leave_space` | `is_member`; the row is locked, and it's refused if the date shown has changed | self; never the owner, or their only group | OK (SPACES-EXIT) |
| `close_space`, `reopen_space` | p_space, row locked; WMT is refused | owner; closing needs the second sign-in step (F17), opening again doesn't; one WMT paused stays WMT's to open | OK (SPACES-EXIT) |

Helpers:

- `private.is_member` and `private.has_role` require an `active` membership. An owner or admin who hasn't passed the second sign-in step (aal2) counts only as a member. Neither helper looks at the Space's own status.
- `private.shares_family`, `current_buddy` and `current_family` don't check membership. That is why R2 and R3 exist.

The 36 service-role-only functions in these tiers trust whatever their caller passes. That is safe only if the Workers check first, which is question 2.

## 2. Worker paths that use the service-role key

The key (`SUPABASE_SERVICE_KEY`) is used in three Workers: payments, notify and registration. The files and quran Workers use only the anon key with the member's own token, so row-level security applies to them.

| Worker and path | Who the caller is | What it trusts from the request | Verdict |
|---|---|---|---|
| payments `POST /v1/paystack/webhook` | HMAC-SHA512 over the raw body, checked before parsing. Constant-time compare. 300-second window on the new header. Unsigned requests get 401. | The reference and event. Every success is re-checked with Paystack. Amount and currency are compared with the stored payment. Repeated events are recognised and skipped. | OK |
| payments `POST /v1/checkout`, `/v1/card/update` | Allowed origin, and the Bearer token checked by Supabase Auth | `space` only. The user and email come from Auth. The amount comes from the plan in the database. The RPC requires an active membership. | OK |
| payments `POST /v1/payments/verify` | Same | `reference`. The payment must belong to the caller. Limited to 20 an hour. | OK |
| payments `POST /v1/admin/refunds` | Same, plus aal2. Test keys only. | `space`, `payment`, `reason`. The RPC requires an owner or admin of that Space, and the payment must be in that Space. The amount comes from the database. | OK |
| payments `GET /v1/health` | Nobody | Nothing. It returns only true or false values. | OK (no rate limit) |
| payments and notify crons | Scheduled, no request | Database rows. Payments re-checks with Paystack before applying. | OK |
| registration `POST /v1/register` | Nobody, by design (public sign-up). Origin check, 8 a minute per IP, 4 KB cap. | Name, email and phone. The RPC validates them. A repeat sign-up for the same email does nothing. | OK (see notes) |

No path takes a user id from the body or the query.

Small points, none urgent:

- The 500 handler copies any `Origin` into its CORS header. The body is generic and no credentials are allowed.
- The old `x-paystack-signature` header has no timestamp, but a replayed event is skipped and still re-checked with Paystack. Drop it once Paystack sends only the new header.
- On registration, anyone can sign up someone else's email first, and the real person's later sign-up is quietly ignored. The list is only used by hand today.

## How to re-run

The test scripts for R1 to R6 go into each fix PR. Each script shows the issue on main's schema and the fix with the migration. Regenerate the inventory with `python3 scripts/security/definer-inventory.py`.

**Part 2** (functions added or changed from 17 to 22 December, open PRs included): [f19-review-dec22.md](f19-review-dec22.md).
