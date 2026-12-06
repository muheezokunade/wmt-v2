-- D-12 (audit, 6 Dec): a pending time-zone change can be cancelled at once, and that is audited;
-- the 30 days still run from the change that was cancelled.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(5);

insert into auth.users (id, email) values ('d6100000-0000-4000-8000-0000000000e1', 'zone-cancel@example.test');
update public.profiles set time_zone = 'Africa/Lagos' where id = 'd6100000-0000-4000-8000-0000000000e1';
select set_config('wmt.test_now', '2027-03-11 10:00+00', true);
select set_config('request.jwt.claims', '{"sub":"d6100000-0000-4000-8000-0000000000e1","role":"authenticated"}', true);
set local role authenticated;

select is(public.set_my_time_zone('Europe/London'), '2027-03-12'::date, 'a change is booked for tomorrow');
select lives_ok($$ select public.set_my_time_zone('Africa/Lagos') $$, 'and can be cancelled straight away (back to the zone in force)');
select throws_ok($$ select public.set_my_time_zone('UTC') $$, 'P0001', 'too_soon', 'a new change still waits 30 days from the last one');
reset role;
select results_eq($$ select time_zone, time_zone_next from public.profiles where id = 'd6100000-0000-4000-8000-0000000000e1' $$,
  $$ values ('Africa/Lagos'::text, null::text) $$, 'nothing is waiting, and Lagos stays');
select is((select count(*)::int from public.audit_log where action = 'profile.time_zone_change_cancelled'
            and target_id = 'd6100000-0000-4000-8000-0000000000e1'), 1, 'the cancellation is in the audit log');

select * from finish();
rollback;
