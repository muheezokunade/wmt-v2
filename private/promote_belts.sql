-- private.promote_belts()
-- Can run it: only other database functions
-- Trigger: member_stats_belts on member_stats
-- Migrations that create or patch it:
--   20270110090000_belts.sql

CREATE OR REPLACE FUNCTION private.promote_belts()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'UPDATE' and new.xp <= old.xp then return null; end if;
  insert into public.member_belts (space_id, user_id, belt, rank, xp_at, reached_at, seen_at)
  select new.space_id, new.user_id, l.belt, l.rank, new.xp, private.rules_now(),
         case when l.rank = 0 then private.rules_now() end
    from private.belt_lines() l
   where l.xp <= new.xp
  on conflict do nothing;
  return null;
end;
$function$;
