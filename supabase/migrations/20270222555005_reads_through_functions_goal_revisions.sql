-- READS-THROUGH-FUNCTIONS, continued: see 20270222555000.
do $$
declare
  v_stop constant timestamptz := clock_timestamp() + interval '60 seconds';
begin
  perform set_config('lock_timeout', '2s', true);
  loop
    begin
      lock table public.goal_revisions in access exclusive mode;
      exit;
    exception when lock_not_available then
      if clock_timestamp() > v_stop then raise; end if;
      perform pg_sleep(0.5);
    end;
  end loop;
end $$;
alter policy goal_revisions_select on public.goal_revisions using (
  exists (select 1 from public.goals g where g.id = goal_revisions.goal_id and g.owner_id = (select private.current_user_id())));
