-- private.xp_gate()
-- Can run it: only other database functions
-- Trigger: xp_ledger_gate on xp_ledger
-- Migrations that create or patch it:
--   20270109090000_rewards_engine.sql
--   20270203095000_belt_hold.sql

CREATE OR REPLACE FUNCTION private.xp_gate()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_used integer;
  v_cap integer;
begin
  -- Dec-45: moved history earns no XP (corrections included, so nothing nets out below 0).
  if coalesce(current_setting('wmt.migrating', true), '') = 'on' then return null; end if;
  if new.amount < 0 then return new; end if;
  new.day := coalesce(new.day, private.member_date(new.space_id, new.user_id));
  -- Nothing while something is overdue. Day results are settled by the day engine, where an
  -- overdue item at the lock already makes the day missed (no XP), and later corrections apply.
  if new.key not like 'day:%'
     and (exists (select 1 from private.overdue_items(new.space_id, new.user_id, private.rules_now()))
          or exists (select 1 from public.subscriptions sub where sub.space_id = new.space_id and sub.user_id = new.user_id
                      and sub.status = 'blocked')) then
    return null;
  end if;
  if private.reward_capped(new.space_id, new.reason) then
    -- One member's awards for a day wait for each other, so the cap holds under rapid tapping.
    perform pg_advisory_xact_lock(hashtextextended('xp-cap:' || new.user_id || ':' || new.day, 0));
    v_cap := private.reward_xp(new.space_id, 'daily_cap_other');
    select coalesce(sum(amount), 0) into v_used
      from public.xp_ledger x
     where x.space_id = new.space_id and x.user_id = new.user_id and x.day = new.day
       and private.reward_capped(x.space_id, x.reason);
    new.amount := least(new.amount, v_cap - v_used);
    if new.amount <= 0 then return null; end if;
  end if;
  return new;
end;
$function$;
