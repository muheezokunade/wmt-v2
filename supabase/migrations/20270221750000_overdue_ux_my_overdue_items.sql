-- OVERDUE-UX (#27, 19 Dec): what is blocking my ticking, read by the same rule that blocks it.
--
-- set_task_done refuses a tick with ticking_blocked while private.overdue_items(space, me, now) has a row.
-- Today used to work out "blocked" on its own from miss_items and the subscription, so the two could
-- disagree: the tick was refused and nothing on the screen said why. This returns those very rows, for
-- the Space the tick goes to, in the order they fell due, with what the card needs to name them.
--
-- kind is the item's kind, or 'membership_fee' for the fee past its grace (that row's id is the
-- subscription's). after_trial: the fee is for a trial that ended unpaid (never a paid month).
create function public.my_overdue_items(p_space uuid)
returns table (
  id                uuid,
  kind              text,
  day               date,
  due_at            timestamptz,
  status            text,
  submitted_via     text,
  note              text,
  amount_kobo       bigint,
  member_first_name text,
  after_trial       boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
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
$$;
revoke execute on function public.my_overdue_items(uuid) from public, anon;
grant execute on function public.my_overdue_items(uuid) to authenticated;
