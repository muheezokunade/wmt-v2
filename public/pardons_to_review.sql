-- public.pardons_to_review(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261216090000_grace.sql
--   20270221192500_f19_r2_removed_members.sql

CREATE OR REPLACE FUNCTION public.pardons_to_review(p_space uuid)
 RETURNS TABLE(id uuid, member_name text, buddy_name text, day date, yes integer, no integer, panel integer, my_vote boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select q.id, m.first_name, b.first_name, q.day,
         (select count(*)::int from public.pardon_votes v where v.request_id = q.id and v.yes),
         (select count(*)::int from public.pardon_votes v where v.request_id = q.id and not v.yes),
         (select count(*)::int from public.pardon_reviewers r where r.space_id = p_space and r.active and private.on_pardon_panel(r.space_id, r.user_id)),
         (select v.yes from public.pardon_votes v where v.request_id = q.id and v.reviewer_id = private.current_user_id())
    from public.pardon_requests q
    join public.profiles m on m.id = q.member_id
    left join public.profiles b on b.id = q.requested_by
   where q.space_id = p_space and q.status = 'open'
     and private.on_pardon_panel(p_space, private.current_user_id())
     and private.current_user_id() not in (q.member_id, coalesce(q.requested_by, '00000000-0000-0000-0000-000000000000'::uuid))
   order by q.created_at
$function$;
