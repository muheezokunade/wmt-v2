-- F18-01 (F-18 review, #271): two buddies' days closing at the same moment deadlocked.
--
-- private.close_member_day settles the member's day award (locking her coin balance), then the
-- buddy coin (locking her buddy's). When both buddies' days close at once (two late syncs, or a
-- late sync while the schedule is running) each holds its own balance and waits for the other's.
-- Postgres aborts one: a member's sync fails, or the schedule skips that member's day.
--
-- Fix: the day award first takes a transaction-level lock for the member and every buddy on
-- record that day, in uuid order, so the second close waits for the first instead. The ledger,
-- the amounts and close_member_day itself are unchanged (#361 and #294 also redefine
-- close_member_day, so this stays in settle). Spends still lock one balance each, as before.

create function private.lock_day_balances(p_space uuid, p_user uuid, p_day date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
$$;
revoke execute on function private.lock_day_balances(uuid, uuid, date) from public, anon, authenticated;

create or replace function private.settle(p_ledger text, p_space uuid, p_user uuid, p_key text, p_target integer, p_reason text, p_day date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_net integer;
  v_rows integer;
  v_system_reward boolean;
  v_balance integer;
  v_delta integer;
  v_forgiven integer;
  v_forgiveness_seq integer;
  v_short integer;
  v_forgiveness_id uuid;
begin
  if p_ledger not in ('coin_ledger', 'xp_ledger') then
    raise exception 'unknown ledger %', p_ledger;
  end if;
  -- Only day/buddy rewards may forgive a clawback; user spends and legacy imports cannot.
  v_system_reward := p_ledger = 'coin_ledger' and (p_key like 'day:%' or p_key like 'buddy:%');
  if v_system_reward then
    -- F18-01: a day award locks the member's balance and then her buddy's (the buddy coin), so two
    -- buddies' days closing at once took the same two locks in opposite orders and deadlocked.
    -- Take both, in one fixed order, before either.
    if starts_with(p_key, 'day:') and p_day is not null then
      perform private.lock_day_balances(p_space, p_user, p_day);
    end if;
    v_balance := private.lock_coin_balance(p_space, p_user);
  end if;

  execute format('select coalesce(sum(amount), 0), count(*) from public.%I
                   where space_id = $1 and user_id = $2 and (key = $3 or key like $3 || '':c%%'')', p_ledger)
    into v_net, v_rows using p_space, p_user, p_key;
  if v_net = p_target then
    return;
  end if;
  v_delta := p_target - v_net;
  if v_system_reward then
    -- These rows balance the ledger but are not part of the reward's target.
    select coalesce(sum(amount),0), count(*) + 1 into v_forgiven, v_forgiveness_seq
      from public.coin_ledger
     where space_id = p_space and user_id = p_user
       and starts_with(key, p_key || ':f');
    if v_delta < 0 then
      v_short := greatest(0, -v_delta - greatest(v_balance, 0));
      if v_short > 0 then
        insert into public.coin_ledger (space_id, user_id, amount, reason, key, day)
        values (p_space, p_user, v_short, 'Forgiven: coins already spent', p_key || ':f' || v_forgiveness_seq, p_day)
        returning id into v_forgiveness_id;
        insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
        values (p_space, null, 'coins.forgiven', 'coin_ledger', v_forgiveness_id,
                jsonb_build_object('key', p_key, 'amount', v_short));
      end if;
    end if;
  end if;

  execute format('insert into public.%I (space_id, user_id, amount, reason, key, day) values ($1, $2, $3, $4, $5, $6)', p_ledger)
    using p_space, p_user, v_delta,
          case when v_rows = 0 then p_reason else p_reason || ' (corrected)' end,
          case when v_rows = 0 then p_key else p_key || ':c' || v_rows end, p_day;
  if v_system_reward and v_delta > 0 and v_forgiven > 0 then
    -- Post the credit first, then offset only the previously forgiven part.
    insert into public.coin_ledger (space_id, user_id, amount, reason, key, day)
    values (p_space, p_user, -least(v_delta, v_forgiven), 'Forgiveness reversed: counted again',
            p_key || ':f' || v_forgiveness_seq, p_day);
  end if;
end;
$function$;
