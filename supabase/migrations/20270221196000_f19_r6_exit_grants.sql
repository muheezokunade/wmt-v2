-- F19-R6 (F-19 review, #381): public.membership_exits kept Supabase's default table grants for
-- authenticated (insert, update, delete, truncate, references, trigger), because its migration
-- (20270131090000_cancel_membership.sql) revoked only anon's. Row-level security stops the inserts,
-- updates and deletes but not TRUNCATE, which emptied the table on a local database. PostgREST can't send
-- a TRUNCATE, so it wasn't reachable through the API, but it was the only public table with these grants.
-- Members keep reading their own exits (and owners and admins their Space's) through the select policy.
revoke all on public.membership_exits from authenticated;
grant select on public.membership_exits to authenticated;
