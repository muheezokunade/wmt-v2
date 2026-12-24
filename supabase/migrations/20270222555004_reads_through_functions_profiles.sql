-- READS-THROUGH-FUNCTIONS, continued: see 20270222555000.
do $$
declare
  v_stop constant timestamptz := clock_timestamp() + interval '60 seconds';
begin
  perform set_config('lock_timeout', '2s', true);
  loop
    begin
      lock table public.profiles in access exclusive mode;
      exit;
    exception when lock_not_available then
      if clock_timestamp() > v_stop then raise; end if;
      perform pg_sleep(0.5);
    end;
  end loop;
end $$;
alter policy profiles_select on public.profiles using (id = (select private.current_user_id()));
