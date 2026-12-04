begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(15);

insert into auth.users (id,email) values
  ('00000000-0000-0000-0000-000000000011','money-member@example.test'),
  ('00000000-0000-0000-0000-000000000012','money-owner@example.test');
insert into public.spaces (id,slug,name) values ('00000000-0000-0000-0000-000000000021','money-test','Money Test');
insert into public.space_settings (space_id,default_time_zone) values ('00000000-0000-0000-0000-000000000021','UTC');
insert into public.memberships (space_id,user_id,role) values
  ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000011','member'),
  ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000012','owner');
select set_config('wmt.test_now','2026-12-03T12:00:00Z',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000011","role":"authenticated"}',true);
set local role authenticated;

select is(public.my_money('00000000-0000-0000-0000-000000000021')->>'month','2026-12-01','An empty tracker opens on the current month');
select public.save_money_entry('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000041','spent',12345,'Food','Lunch','2026-11-25');
select public.save_money_entry('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000041','spent',12345,'Food','Lunch','2026-11-25');
select public.save_money_month('00000000-0000-0000-0000-000000000021','2026-12-01',100000,null,null,null,'budget');

select is(public.my_money('00000000-0000-0000-0000-000000000021')->>'month','2026-11-01','Money selects the latest month with transactions, even when a newer month has a budget');
select is(public.my_money('00000000-0000-0000-0000-000000000021')->>'spent','12345','Retrying the transaction preserves the exact kobo amount');
select is(public.my_money('00000000-0000-0000-0000-000000000021','2026-12-01')->>'spent','0','A member can open a different month');
select throws_ok($$
  select public.import_legacy_money('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000099','[]')
$$,'42501',null,'Members cannot run the cutover importer');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000012","role":"authenticated"}',true);
select is_empty($$ select id from public.money_entries $$,'The Space owner cannot read another member’s money');
select throws_ok($$ select public.save_money_entry('00000000-0000-0000-0000-000000000021',
  '00000000-0000-0000-0000-000000000041','spent',99999,'Food','','2026-11-25') $$,'42501','money_entry_not_available','An entry ID cannot be used to edit another member’s money');

reset role;
select set_config('money.test_rows',$json$[
 {"table":"fin_accounts","row":{"id":"00000000-0000-0000-0000-000000000050","user_id":"00000000-0000-0000-0000-000000000099","currency":"USD"}},
 {"table":"fin_transactions","row":{"id":"00000000-0000-0000-0000-000000000051","user_id":"00000000-0000-0000-0000-000000000099","type":"expense","amount":"150.20","category_name":"Savings Transfer","is_transfer":true,"date":"2026-11-26"}},
 {"table":"fin_transactions","row":{"id":"00000000-0000-0000-0000-000000000052","user_id":"00000000-0000-0000-0000-000000000099","type":"income","amount":"3500.83","category_name":"Salary","date":"2026-11-27"}},
 {"table":"fin_savings_contributions","row":{"id":"00000000-0000-0000-0000-000000000053","user_id":"00000000-0000-0000-0000-000000000099","amount":"150.20","date":"2026-11-26","transaction_id":"00000000-0000-0000-0000-000000000051"}},
 {"table":"fin_transactions","row":{"id":"00000000-0000-0000-0000-000000000054","user_id":"00000000-0000-0000-0000-000000000099","type":"income","amount":"100.00","category_name":"Salary","date":"2026-11-27","account_id":"00000000-0000-0000-0000-000000000050"}},
 {"table":"fin_reminder_preferences","row":{"user_id":"00000000-0000-0000-0000-000000000099","weekly_checkin":false}},
 {"table":"fin_budgets","row":{"id":"00000000-0000-0000-0000-000000000055","user_id":"00000000-0000-0000-0000-000000000099","month_start":"2026-11-01","overall_target":"12000.00"}},
 {"table":"fin_savings_goals","row":{"id":"00000000-0000-0000-0000-000000000056","user_id":"00000000-0000-0000-0000-000000000099","name":"Emergency fund","target_amount":"100.00","current_amount":"32.00"}}
]$json$,true);
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select is((public.import_legacy_money('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000011',
 '00000000-0000-0000-0000-000000000099',current_setting('money.test_rows')::jsonb)->>'source_rows_inserted')::int,
 8,'The import retains all source records, including accounts and preferences without their own ID');
select is((public.import_legacy_money('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000011',
 '00000000-0000-0000-0000-000000000099',current_setting('money.test_rows')::jsonb)->>'money_entries_inserted')::int,
 0,'Retrying the same import creates no duplicate entries');
select throws_ok($$ select public.import_legacy_money('00000000-0000-0000-0000-000000000021',
 '00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000088',current_setting('money.test_rows')::jsonb) $$,
 '22023','money_invalid_import','A bundle for an unrelated source member is rejected');

reset role;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000011","role":"authenticated"}',true);
set local role authenticated;
select is(public.my_money('00000000-0000-0000-0000-000000000021')->>'saved','15020','A savings transfer and its linked contribution count once');
select is(public.my_money('00000000-0000-0000-0000-000000000021')->>'income','350083','NGN income is exact and foreign currency is excluded');
select is((public.my_money('00000000-0000-0000-0000-000000000021')->'plan'->>'budget_kobo')::bigint,
 1200000::bigint,'The legacy budget is usable on the target month');
select is((public.my_money('00000000-0000-0000-0000-000000000021')->'goals'->0->>'progress_kobo')::bigint,
 3200::bigint,'The legacy savings goal preserves its progress');
select is(jsonb_array_length(public.export_my_data()->'money_legacy_rows'),8,'The member can download all their source finance rows');

select * from finish();
rollback;
