-- public.my_overdue_items(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221750000_overdue_ux_my_overdue_items.sql

CREATE OR REPLACE FUNCTION public.my_overdue_items(p_space uuid)
 RETURNS TABLE(id uuid, kind text, day date, due_at timestamp with time zone, status text, submitted_via text, note text, amount_kobo bigint, member_first_name text, after_trial boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return query
    select o.id,
           case when s.id is not null then 'membership_fee' else o.kind::text end,
           o.day, o.due_at, o.status::text,
           case when s.id is not null then null else o.submitted_via end,
           case when s.id is not null then null else o.note end,
           case when s.id is not null then p.amount_kobo else o.amount_kobo end,
           case when o.kind = 'buddy_note' then pr.first_name end,
           case when s.id is not null then s.current_period_end is null end
      from private.overdue_items(p_space, v_user, private.rules_now()) o
      left join public.subscriptions s on s.id = o.id and s.space_id = p_space and s.user_id = v_user
      left join public.member_plans p on p.id = s.plan_id
      left join public.profiles pr on pr.id = o.member_id and o.member_id <> v_user
     order by o.due_at, o.id;
end;
$function$;
