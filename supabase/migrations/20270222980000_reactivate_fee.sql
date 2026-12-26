-- REACTIVATE-FEE (Reviewer, #830 26 Dec 07:12 and 07:56; for REST-MOVE, #896): someone who came over from the old app
-- switched off has no membership to thaw when an admin reactivates them, and the move's map rules out free days
-- (newcomer_free_until, start_trial), so no fee would ever fall due. REST-MOVE gives each of them rules first, so nothing
-- counts until the day after they accept the rules. Their membership falls due on that first counted day, as for the
-- January returners, with the usual five days to pay after it: not on the day after an admin's tap.
--   * Reactivated, rules still waiting: no membership yet. It is made when they accept (private.rules_accepted).
--   * Reactivated with no rules waiting: due tomorrow, their first counted day.
-- Never due before 1 January, when everyone else's is: the days themselves count from Day 1 (Reviewer, #830 08:41, 3).
-- Someone the owner has made free, or an admin, owes nothing (private.pays_no_fee, NO-FEE 930000).
-- Built on Monday's updates: SOLO (920000) and FEE-DEADLINE (940000) patch reactivate_member first.
-- Only for someone in the move's map with no membership running. Everyone else's reactivation is unchanged, except that
-- anyone whose rules are still waiting isn't told "Your days count from tomorrow" (new words: Muheez sees them first).
-- Number: goes out after Monday's updates (Reviewer, 07:56). Waits for Muheez's yes: nobody is reactivated before it.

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

  -- REACTIVATE-FEE: came over from the old app switched off, with no membership running. Rules still waiting: it is made
  -- when they accept them, due on Day 1 (private.rules_accepted). Otherwise it falls due tomorrow, their first counted day.
  -- No card, so nothing is charged: the usual five days to pay follow.
  if x.subscription_id is null
     and exists (select 1 from migration.id_map where old_table = 'users' and new_id = p_user)
     and not exists (select 1 from public.subscriptions where space_id = p_space and user_id = p_user and status not in ('cancelled', 'ended'))
     and not exists (select 1 from private.rules_first where space_id = p_space and user_id = p_user and first_day is null)
     and not private.pays_no_fee(p_space, p_user) then
    insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
    select p_space, p_user, pl.id, 'active', v_now, d.due, d.due
      from (select greatest(v_until + 1, date '2027-01-01')::timestamp at time zone 'Africa/Lagos' as due) d
      cross join lateral (select id from public.member_plans
                           where space_id = p_space and active and interval_months = 1 order by created_at limit 1) pl;
  end if;$n$);

-- "Your days count from tomorrow" isn't true for someone whose rules are still waiting.
select pg_temp.patch('public.reactivate_member(uuid,uuid,uuid)'::regprocedure,
$o$    'Your membership is active again. Your days count from tomorrow.',$o$,
$n$    case when exists (select 1 from private.rules_first where space_id = p_space and user_id = p_user and first_day is null)
         then 'Your membership is active again. Your days count from the day after you accept the rules.'
         else 'Your membership is active again. Your days count from tomorrow.' end,$n$);

-- Accepting the rules sets Day 1. For someone reactivated after coming over switched off, their membership falls due then.
select pg_temp.patch('private.rules_accepted()'::regprocedure,
$o$   where space_id = new.space_id and user_id = new.user_id and first_day is null;
  return null;$o$,
$n$   where space_id = new.space_id and user_id = new.user_id and first_day is null;
  -- REACTIVATE-FEE: came over from the old app switched off, brought back, paying, no membership running: due on Day 1,
  -- Lagos midnight, never before 1 January, as for the January returners. No card, so nothing is charged: the usual five days to pay follow.
  if found then
    insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
    select new.space_id, new.user_id, pl.id, 'active', private.rules_now(), d.due, d.due
      from private.rules_first r
      cross join lateral (select greatest(r.first_day, date '2027-01-01')::timestamp at time zone 'Africa/Lagos' as due) d
      cross join lateral (select id from public.member_plans
                           where space_id = new.space_id and active and interval_months = 1 order by created_at limit 1) pl
     where r.space_id = new.space_id and r.user_id = new.user_id
       and exists (select 1 from migration.id_map where old_table = 'users' and new_id = new.user_id)
       and not private.pays_no_fee(new.space_id, new.user_id)
       and exists (select 1 from public.memberships m where m.space_id = new.space_id and m.user_id = new.user_id and m.status = 'active')
       and exists (select 1 from public.member_deactivations x where x.space_id = new.space_id and x.user_id = new.user_id
                     and x.reactivated_at is not null and x.subscription_id is null)
       and not exists (select 1 from public.subscriptions s where s.space_id = new.space_id and s.user_id = new.user_id
                         and s.status not in ('cancelled', 'ended'));
  end if;
  return null;$n$);

-- The owner's Reactivate sheet: whether this member's rules are still waiting, so it doesn't promise "days count from
-- tomorrow" (Reviewer, #830 08:41). Owners and admins of the group only; anyone else gets false. Reads one flag.
create function public.rules_waiting(p_space uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_space in (select private.reader_admin_spaces())
     and exists (select 1 from private.rules_first r where r.space_id = p_space and r.user_id = p_user and r.first_day is null)
$$;
revoke all on function public.rules_waiting(uuid, uuid) from public, anon;
grant execute on function public.rules_waiting(uuid, uuid) to authenticated;

drop function pg_temp.patch(regprocedure, text, text);
