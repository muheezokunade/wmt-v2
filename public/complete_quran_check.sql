-- public.complete_quran_check(p_check uuid, p_rating integer, p_feedback text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270101090000_quran_circle.sql

CREATE OR REPLACE FUNCTION public.complete_quran_check(p_check uuid, p_rating integer, p_feedback text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_rating is null then raise exception 'rating_required' using errcode = '22023'; end if;
  update public.quran_recitations set rating = p_rating, feedback = btrim(p_feedback), checked_at = private.rules_now(),
      revision_due_on = case when p_rating < 3 then private.quran_day(space_id,member_id) + 1 end
    where id = p_check and checker_id = private.current_user_id() and checked_at is null
      and private.quran_role(circle_id) in ('facilitator','deputy','checker')
      and exists (select 1 from public.quran_circle_members m where m.circle_id = quran_recitations.circle_id
        and m.user_id = quran_recitations.member_id and m.status = 'active');
  if not found then raise exception 'check_not_available' using errcode = '42501'; end if;
end $function$;
