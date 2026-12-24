-- READS-THROUGH-FUNCTIONS, continued: see 20270222555000.
do $$
declare
  v_stop constant timestamptz := clock_timestamp() + interval '60 seconds';
begin
  perform set_config('lock_timeout', '2s', true);
  loop
    begin
      lock table public.payment_methods in access exclusive mode;
      exit;
    exception when lock_not_available then
      if clock_timestamp() > v_stop then raise; end if;
      perform pg_sleep(0.5);
    end;
  end loop;
end $$;
alter policy payment_methods_select on public.payment_methods using (
  exists (select 1 from public.billing_customers c where c.id = payment_methods.customer_id and c.user_id = (select private.current_user_id())));
