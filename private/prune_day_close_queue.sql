-- private.prune_day_close_queue(p_limit integer)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221250000_f03_day_close.sql

CREATE OR REPLACE FUNCTION private.prune_day_close_queue(p_limit integer DEFAULT 1000)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_count integer;
begin
  if p_limit is null or p_limit not between 1 and 5000 then
    raise exception 'Invalid day close prune bound' using errcode='22023';
  end if;
  delete from private.day_close_queue q
  using (select space_id,user_id,day from private.day_close_queue
          where status='done' and finished_at<clock_timestamp()-interval '14 days'
          order by finished_at limit p_limit) old
  where q.space_id=old.space_id and q.user_id=old.user_id and q.day=old.day;
  get diagnostics v_count=row_count;
  return v_count;
end $function$;
