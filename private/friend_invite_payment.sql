-- private.friend_invite_payment()
-- Can run it: only other database functions
-- Trigger: payments_friend_invite on payments
-- Migrations that create or patch it:
--   20270221820000_invite_1_friend_invites.sql

CREATE OR REPLACE FUNCTION private.friend_invite_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_inv public.friend_invites;
  v_reward integer := private.friend_reward();
  v_balance integer;
  v_short integer;
  v_forgiveness_id uuid;
  v_day date := (private.rules_now() at time zone 'Africa/Lagos')::date;
  v_name text;
begin
  if new.kind <> 'membership' or new.user_id is null or new.status is not distinct from old.status then
    return new;
  end if;

  if new.status = 'success' then
    select * into v_inv from public.friend_invites
     where space_id = new.space_id and invitee_id = new.user_id and status = 'joined' for update;
    if v_inv.id is null then return new; end if;
    -- Her first membership payment only: any other paid (or since reversed) one means this isn't it.
    if exists (select 1 from public.payments q
                where q.space_id = new.space_id and q.user_id = new.user_id and q.kind = 'membership'
                  and q.id <> new.id and q.status in ('success', 'reversed')) then
      return new;
    end if;
    -- The inviter must still be an active member to be paid.
    if not exists (select 1 from public.memberships m where m.space_id = new.space_id and m.user_id = v_inv.inviter_id and m.status = 'active') then
      return new;
    end if;
    perform private.settle('coin_ledger', new.space_id, v_inv.inviter_id, 'invite:' || new.user_id, v_reward,
                           'A friend you invited joined', v_day);
    update public.friend_invites set status = 'paid', payment_id = new.id, rewarded_at = private.rules_now() where id = v_inv.id;
    select nullif(btrim(first_name), '') into v_name from public.profiles where id = new.user_id;
    perform private.queue_notification(new.space_id, v_inv.inviter_id, 'system',
      coalesce(v_name, 'Your friend') || ' paid: +' || v_reward || ' coins',
      'Thank you for bringing ' || coalesce(v_name, 'them') || ' to We Move Tomorrow.',
      '/you/invite', 'invite:' || new.user_id);
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (new.space_id, null, 'friend_invite.rewarded', 'friend_invites', v_inv.id,
            jsonb_build_object('payment_id', new.id, 'coins', v_reward, 'inviter_id', v_inv.inviter_id));
    return new;
  end if;

  if new.status = 'reversed' and old.status = 'success' then
    select * into v_inv from public.friend_invites where payment_id = new.id and status = 'paid' for update;
    if v_inv.id is null then return new; end if;
    -- Choice (a): take back what's there and forgive the rest, so her balance never goes below 0.
    v_balance := private.lock_coin_balance(new.space_id, v_inv.inviter_id);
    v_short := greatest(0, v_reward - greatest(v_balance, 0));
    if v_short > 0 then
      insert into public.coin_ledger (space_id, user_id, amount, reason, key, day)
      values (new.space_id, v_inv.inviter_id, v_short, 'Forgiven: coins already spent', 'invite:' || new.user_id || ':f1', v_day)
      on conflict (space_id, user_id, key) do nothing
      returning id into v_forgiveness_id;
      if v_forgiveness_id is not null then
        insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
        values (new.space_id, null, 'coins.forgiven', 'coin_ledger', v_forgiveness_id,
                jsonb_build_object('key', 'invite:' || new.user_id, 'amount', v_short));
      end if;
    end if;
    perform private.settle('coin_ledger', new.space_id, v_inv.inviter_id, 'invite:' || new.user_id, 0,
                           'Your friend''s payment was refunded', v_day);
    update public.friend_invites set status = 'refunded', refunded_at = private.rules_now() where id = v_inv.id;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (new.space_id, null, 'friend_invite.reversed', 'friend_invites', v_inv.id,
            jsonb_build_object('payment_id', new.id, 'forgiven', v_short));
  end if;
  return new;
end;
$function$;
