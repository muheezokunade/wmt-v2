-- The ledger trigger upserts signed deltas. A CHECK would reject the proposed
-- negative INSERT before ON CONFLICT can apply a valid spend to existing coins.
-- Debit-first history also needs to settle within one transaction. Check the
-- final balance, while the writing transaction still owns the row lock.
create function private.check_coin_balance()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select from public.member_stats
              where space_id = new.space_id and user_id = new.user_id and coins < 0) then
    raise exception using errcode = '23514', message = 'negative coin balance',
      constraint = 'member_stats_coins_nonnegative';
  end if;
  return null;
end;
$$;
revoke all on function private.check_coin_balance() from public, anon, authenticated, service_role;

-- No silent repair. Prevent a gap between the scan and enabling the backstop.
do $$
declare negatives bigint;
begin
  lock table public.member_stats in share row exclusive mode;
  select count(*) into negatives from public.member_stats where coins < 0;
  raise notice 'Coin preflight: % negative balances', negatives;
  if negatives <> 0 then
    raise exception 'Resolve negative coin balances before enabling the backstop';
  end if;

  create constraint trigger member_stats_coins_nonnegative
    after insert or update on public.member_stats
    deferrable initially deferred
    for each row when (new.coins < 0)
    execute function private.check_coin_balance();
end;
$$;
