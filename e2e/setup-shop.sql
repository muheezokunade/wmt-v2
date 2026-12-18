-- G-05: opens the coin shop on the runner's own database, with two made-up rewards, and gives the test member
-- the coins for one. LOCAL SUPABASE ONLY (.github/workflows/e2e-local.yml): the shop stays off everywhere else.
\set ON_ERROR_STOP on
begin;
select set_config('wmt.e2e_email', :'email', true);
do $$
declare
  v_email text := current_setting('wmt.e2e_email');
  v_user uuid := (select id from auth.users where email = v_email);
  v_space uuid := (select id from public.spaces where slug = 'wmt');
begin
  if v_email !~ '^qa-e2e(\+pr\d+)?@example\.test$' then raise exception 'Not a test member address'; end if;
  if v_user is null or v_space is null then raise exception 'Run setup-member first'; end if;
  update public.platform_flags set enabled = true where key = 'coin_shop';
  insert into public.shop_rewards (space_id, name, description, coins, stock, options, physical, shown) values
    (v_space, 'Sample bottle', 'Placeholder for the end-to-end test.', 1000, 3, '{Ivory,Green}', true, true),
    (v_space, 'Sample prize', 'Placeholder for the end-to-end test.', 900000, 50, '{}', true, true);
  perform private.settle('coin_ledger', v_space, v_user, 'e2e:shop-coins:' || (extract(epoch from clock_timestamp()) * 1000)::bigint,
                         1000, 'Test coins (coin shop)', null);
end $$;
commit;
select 'The coin shop is open on this local database' as done;
