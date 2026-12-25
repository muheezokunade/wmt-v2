-- CARD-CHANGE-ONLY: the card-change step runs for card changes only.
-- It waits 2 seconds at most for its table, then lets what's behind it through and tries again, for up to 60 seconds.
do $$
declare
  v_stop constant timestamptz := clock_timestamp() + interval '60 seconds';
begin
  perform set_config('lock_timeout', '2s', true);
  loop
    begin
      lock table public.payments in access exclusive mode;
      exit;
    exception when lock_not_available then
      if clock_timestamp() > v_stop then raise; end if;
      perform pg_sleep(0.5);
    end;
  end loop;
end $$;
drop trigger payments_card_update on public.payments;
create trigger payments_card_update after update of status on public.payments
  for each row when (new.status = 'success' and old.status <> 'success' and new.kind = 'other' and new.reference like 'wmt\_c%')
  execute function private.card_update_applied();
