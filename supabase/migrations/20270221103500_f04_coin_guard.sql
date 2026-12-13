-- F-04: serialize guarded user spending and forgive spent day/buddy coin clawbacks.
create function private.lock_coin_balance(p_space uuid,p_user uuid)
returns integer language plpgsql volatile security definer set search_path = ''
as $$
declare v_coins integer;
begin
  select m.coins into v_coins from public.member_stats m
   where m.space_id = p_space and m.user_id = p_user
   for update;
  return coalesce(v_coins,0);
end;
$$;

revoke execute on function private.lock_coin_balance(uuid,uuid) from public,anon,authenticated;

create or replace function private.settle(p_ledger text, p_space uuid, p_user uuid, p_key text, p_target integer,
                               p_reason text, p_day date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

create or replace function public.bail_out_miss_item(p_item uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_item public.miss_items;
  v_cost integer;
begin
  select * into v_item from public.miss_items where id = p_item and owner_id = v_user for update;
  if v_item.id is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_item.kind = 'buddy_note' then raise exception 'no_bail_out' using errcode = 'P0001'; end if;
  if v_item.status not in ('open', 'submitted') then raise exception 'not_open' using errcode = 'P0001'; end if;
  v_cost := case v_item.kind when 'reflection_note' then 100 else 50 end;
  if private.lock_coin_balance(v_item.space_id, v_user) < v_cost then
    raise exception 'not_enough_coins' using errcode = 'P0001';
  end if;
  -- Through settle, so a bail-out after a refund (the item voided, then opened again) is a new
  -- correction row rather than a clash on the ledger key.
  perform private.settle('coin_ledger', v_item.space_id, v_user, 'bail:' || v_item.id, -v_cost,
          case v_item.kind when 'reflection_note' then 'Bail-out: voice note' else 'Bail-out: donation' end,
          v_item.day);
  update public.miss_items set status = 'bailed_out', bailed_at = now() where id = p_item;
  return v_cost;
end;
$$;

create or replace function public.request_pardon(p_space uuid, p_member uuid, p_day date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_id uuid;
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_member = v_user then raise exception 'own_pardon' using errcode = 'P0001'; end if;
  if private.current_buddy(p_space, p_member) is distinct from v_user then raise exception 'not_the_buddy' using errcode = '42501'; end if;
  if not coalesce((select standin_pardon from public.space_settings where space_id = p_space), true) then
    raise exception 'pardons_off' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.day_results where space_id = p_space and user_id = p_member and day = p_day and status = 'missed') then
    raise exception 'not_missed' using errcode = 'P0001';
  end if;
  if p_day < private.member_date(p_space, p_member) - 7 then raise exception 'too_late' using errcode = 'P0001'; end if;
  if (select count(*) from public.pardon_reviewers where space_id = p_space and active) < 3 then
    raise exception 'panel_too_small' using errcode = 'P0001';
  end if;
  if private.lock_coin_balance(p_space, v_user) < 10 then
    raise exception 'not_enough_coins' using errcode = 'P0001';
  end if;
  insert into public.pardon_requests (space_id, member_id, day, requested_by) values (p_space, p_member, p_day, v_user)
  returning id into v_id;
  perform private.settle('coin_ledger', p_space, v_user, 'pardon:' || v_id, -10, 'Stood in for your buddy''s pardon', p_day);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_user, 'pardon.requested', 'pardon_requests', v_id, jsonb_build_object('member', p_member, 'day', p_day));
  -- Audit (6 Dec): the panel members who may vote are told a request is waiting.
  perform private.queue_notification(p_space, pr.user_id, 'system', 'A pardon request needs your vote',
            'Open Grace to vote yes or no.', '/you/grace', 'pardon-vote:' || v_id || ':' || pr.user_id)
     from public.pardon_reviewers pr
    where pr.space_id = p_space and pr.active and pr.user_id not in (p_member, v_user);
  return v_id;
exception when unique_violation then
  raise exception 'already_requested' using errcode = 'P0001';
end;
$$;
