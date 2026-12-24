-- READS-THROUGH-FUNCTIONS: the app reads these tables only for the signed-in person, and everything else through functions.
-- One table in each file, 555000 to 555007, on purpose. Each file is its own step, so it holds one table and waits for no other. All in
-- one step, it and a member's tick could each hold a table the other wanted, and Postgres would stop one of them.
-- It waits 2 seconds at most for its table, then lets the ticks behind it through and tries again, for up to 60 seconds.
do $$
declare
  v_stop constant timestamptz := clock_timestamp() + interval '60 seconds';
begin
  perform set_config('lock_timeout', '2s', true);
  loop
    begin
      lock table public.goals in access exclusive mode;
      exit;
    exception when lock_not_available then
      if clock_timestamp() > v_stop then raise; end if;
      perform pg_sleep(0.5);
    end;
  end loop;
end $$;
alter policy goals_select on public.goals using (owner_id = (select private.current_user_id()));
