-- private.lock_day_balances(p_space uuid, p_user uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221190000_f18_01_buddy_lock_order.sql

CREATE OR REPLACE FUNCTION private.lock_day_balances(p_space uuid, p_user uuid, p_day date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_member uuid;
begin
  for v_member in
    select m from (
      select p_user as m
      union
      select case when b.member_a = p_user then b.member_b else b.member_a end
        from public.buddy_pairs b
       where b.space_id = p_space and b.kind = 'buddy' and p_user in (b.member_a, b.member_b)
         and b.started_on <= p_day and (b.ended_on is null or p_day < b.ended_on)
    ) s
    order by m
  loop
    perform pg_advisory_xact_lock(hashtextextended('wmt.day_balances:' || p_space || ':' || v_member, 0));
  end loop;
end;
$function$;
