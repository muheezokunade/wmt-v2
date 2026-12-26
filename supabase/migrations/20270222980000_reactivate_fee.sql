-- REACTIVATE-FEE (Reviewer, #830 26 Dec 07:12; for REST-MOVE, #896): someone who came over from the old app switched off
-- has no membership to thaw when an admin reactivates them, and the move's map rules out free days (newcomer_free_until,
-- start_trial), so no fee would ever fall due. Now, as for the January returners, their membership falls due on their
-- first counted day (reactivation's "your days count from tomorrow"), with the usual five days to pay after it.
-- Only for someone in the move's map with no membership running. Everyone else's reactivation is unchanged.
-- Waits for Muheez's yes: nobody from the old app is reactivated before it.

drop function if exists pg_temp.patch(regprocedure, text, text);
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'REACTIVATE-FEE: % has changed; update this migration', p_fn;
  end if;
  execute replace(def, p_old, p_new);
end $$;

-- After the days away became pauses, so pause_moves_fee doesn't move a membership made here by those days.
select pg_temp.patch('public.reactivate_member(uuid,uuid,uuid)'::regprocedure,
$o$  perform private.refresh_streak(p_space, p_user);$o$,
$n$  perform private.refresh_streak(p_space, p_user);

  -- REACTIVATE-FEE: came over from the old app switched off, with no membership running: it falls due on their first
  -- counted day (tomorrow), as for the January returners. No card, so nothing is charged: the usual five days to pay follow.
  if x.subscription_id is null
     and exists (select 1 from migration.id_map where old_table = 'users' and new_id = p_user)
     and not exists (select 1 from public.subscriptions where space_id = p_space and user_id = p_user and status not in ('cancelled', 'ended')) then
    insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
    select p_space, p_user, pl.id, 'active', v_now, d.due, d.due
      from (select (v_until + 1)::timestamp at time zone 'Africa/Lagos' as due) d
      cross join lateral (select id from public.member_plans
                           where space_id = p_space and active and interval_months = 1 order by created_at limit 1) pl;
  end if;$n$);

drop function pg_temp.patch(regprocedure, text, text);
