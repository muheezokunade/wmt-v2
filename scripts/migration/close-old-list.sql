-- OLD-ACCOUNTS-CLOSE, part 1 of 2. Run on v2 PRODUCTION (SQL editor), after the move's compare matches. Reads only.
--
-- Lists the old-app accounts that THIS night's move brought over, so part 2 can close them in the old app and nobody
-- ticks in two places. It reaches only:
--   - accounts the move linked to a v2 account within the window below (a re-run keeps the first time, so the beta
--     families, moved on 20 December, are never in it);
--   - accounts still active in the old app's export (one already closed stays as it is);
--   - members, not admins (the old app's admins keep its admin pages).
-- Copy the `old_ids` cell as it is (from `{` to `}`) into part 2. It holds ids only, never a name or an email: don't
-- paste it anywhere else.
--
-- The window, in UTC: 22:00 on the 29th is 23:00 Lagos, when the old app's day locks. For the 1 January run, change
-- both lines to that night's.
select count(*) as members,
       '{' || coalesce(string_agg(m.old_id, ',' order by m.old_id), '') || '}' as old_ids
  from migration.id_map m
  join migration.old_users u on u.id::text = m.old_id
 where m.old_table = 'users'
   and m.moved_at >= timestamptz '2026-12-29 22:00+00'
   and m.moved_at <  timestamptz '2026-12-30 07:00+00'
   and coalesce(u.is_active, true)
   and not coalesce(u.is_admin, false);
