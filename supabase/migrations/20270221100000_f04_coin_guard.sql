-- F-04: serialize voluntary debits. Never repair historical balances silently.
do $$
declare v_negative bigint;
begin
  select count(*) into v_negative from public.member_stats where coins < 0;
  if v_negative > 0 then
    raise exception 'F-04 preflight: % negative coin balances; reconcile their source ledger before validating the guard', v_negative;
  end if;
end;
$$;

-- ON CONFLICT would check a negative inserted amount before reaching its update.
-- Seed the key with zero and apply the signed amount through the update instead.
create or replace function private.ledger_to_stats()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.member_stats (space_id,user_id) values (new.space_id,new.user_id)
  on conflict (space_id,user_id) do nothing;
  update public.member_stats
     set coins = coins + case when tg_table_name = 'coin_ledger' then new.amount else 0 end,
         xp = xp + case when tg_table_name = 'xp_ledger' then new.amount else 0 end,
         updated_at = now()
   where space_id = new.space_id and user_id = new.user_id;
  return new;
end;
$$;

alter table public.member_stats add constraint member_stats_coins_nonnegative check (coins >= 0);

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
