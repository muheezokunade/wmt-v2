-- READS-THROUGH-FUNCTIONS, continued: see 20270222555000.
do $$
declare
  v_stop constant timestamptz := clock_timestamp() + interval '60 seconds';
begin
  perform set_config('lock_timeout', '2s', true);
  loop
    begin
      lock table public.day_results in access exclusive mode;
      exit;
    exception when lock_not_available then
      if clock_timestamp() > v_stop then raise; end if;
      perform pg_sleep(0.5);
    end;
  end loop;
end $$;
alter policy day_results_select on public.day_results using (
  user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));
