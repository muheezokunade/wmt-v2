-- private.friend_reward()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221820000_invite_1_friend_invites.sql

CREATE OR REPLACE FUNCTION private.friend_reward()
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$ select 50 $function$;
