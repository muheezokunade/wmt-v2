-- MOVED-ACTIONS follow-up (Reviewer, #27, 23 Dec): my_excused_actions() listed only actions with no end date. The move
-- ended moved members' December actions on 31 December, so a moved sister's goal editor couldn't see which of them
-- she had marked for excused days (the switch showed off; Today still set them aside, as it reads tasks.excused).
-- Now it lists every marked action of hers that runs to its goal month's last day or later: the same rule as the
-- app's monthActions (src/lib/goals.ts). An action replaced or deleted mid-month still isn't listed.
create or replace function public.my_excused_actions()
returns setof uuid
language sql
stable security definer
set search_path = ''
as $$
  select t.id from public.tasks t
    left join public.goals g on g.id = t.goal_id
   where t.owner_id = private.current_user_id() and t.excused
     and (t.effective_to is null
          or (g.id is not null and t.effective_to >= (g.month + interval '1 month - 1 day')::date))
$$;
revoke all on function public.my_excused_actions() from public, anon;
grant execute on function public.my_excused_actions() to authenticated;
