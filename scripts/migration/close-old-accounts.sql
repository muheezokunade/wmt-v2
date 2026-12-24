-- OLD-ACCOUNTS-CLOSE, part 2 of 2. Run on the OLD APP (its SQL editor). Writes: needs Muheez's yes (#27, 22 Dec).
--
-- Paste part 1's `old_ids` cell between the quotes, in place of PASTE_OLD_IDS_HERE, and run. It closes exactly those
-- accounts, as the old app's Deactivate does for an account: the member sees "Cohort Access Paused" and can't tick.
-- Unlike that button, it ends no buddy pair and sends no notification, so reopening one account is one line (below).
--
-- `closed` should equal part 1's `members`. Running it again closes nothing more (it gives 0). It never touches an
-- admin, an account that's already closed, or one that isn't in the list.
with closed as (
  update public.users
     set is_active = false
   where id = any ('PASTE_OLD_IDS_HERE'::uuid[])
     and coalesce(is_active, true)       -- the same two rules as part 1, so `closed` equals `members`
     and not coalesce(is_admin, false)
  returning id
)
select count(*) as closed from closed;

-- To reopen one member, in the old app, with the id from the "Undo for one member" query in
-- docs/runbooks/migration-switch.md:
--   update public.users set is_active = true where id = 'OLD_ID' returning is_active;
