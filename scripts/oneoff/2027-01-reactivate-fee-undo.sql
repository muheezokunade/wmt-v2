-- Undo REACTIVATE-FEE (20270222998600) by itself: psql -v ON_ERROR_STOP=1 -1 -f, then remove its row from
-- supabase_migrations.schema_migrations. Put the app back first (the Reactivate sheet calls rules_waiting). Each piece it
-- put in must be found exactly once and goes back to what was there; rules_waiting goes. A membership it already made stays.
create function pg_temp.unpatch(p_fn regprocedure, p_new text, p_old text) returns void language plpgsql as $$
declare
  def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_new, ''))) / length(p_new) <> 1 then
    raise exception 'REACTIVATE-FEE undo: % is not as REACTIVATE-FEE left it', p_fn;
  end if;
  execute replace(def, p_new, p_old);
end $$;

select pg_temp.unpatch('private.rules_accepted()'::regprocedure,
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
  return null;$n$,
$o$   where space_id = new.space_id and user_id = new.user_id and first_day is null;
  return null;$o$);

select pg_temp.unpatch('public.reactivate_member(uuid,uuid,uuid)'::regprocedure,
$n$    case when exists (select 1 from private.rules_first where space_id = p_space and user_id = p_user and first_day is null)
         then 'Your membership is active again. Your days count from the day after you accept the rules.'
         else 'Your membership is active again. Your days count from tomorrow.' end,$n$,
$o$    'Your membership is active again. Your days count from tomorrow.',$o$);

select pg_temp.unpatch('public.reactivate_member(uuid,uuid,uuid)'::regprocedure,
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
  end if;$n$,
$o$  perform private.refresh_streak(p_space, p_user);$o$);

drop function pg_temp.unpatch(regprocedure, text, text);
drop function public.rules_waiting(uuid, uuid);
