-- D-12 (audit, 6 Dec): a free day added for today re-closes a member whose day had already closed.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(2);

insert into auth.users (id, email) values
  ('d6300000-0000-4000-8000-0000000000a1', 'free-owner@example.test'),
  ('d6300000-0000-4000-8000-0000000000e1', 'free-dubai@example.test');
update public.profiles set time_zone = 'Asia/Dubai' where id = 'd6300000-0000-4000-8000-0000000000e1';
insert into public.spaces (id, slug, name) values ('d6300000-0000-4000-8000-0000000000b1', 'free-reclose', 'Free reclose');
insert into public.space_settings (space_id) values ('d6300000-0000-4000-8000-0000000000b1');
insert into public.memberships (space_id, user_id, role) values
  ('d6300000-0000-4000-8000-0000000000b1', 'd6300000-0000-4000-8000-0000000000a1', 'owner'),
  ('d6300000-0000-4000-8000-0000000000b1', 'd6300000-0000-4000-8000-0000000000e1', 'member');
-- 21:00 in Lagos on the 10th: the Space's day is still open, but Dubai's 11pm lock has passed and her day closed as missed.
select set_config('wmt.test_now', '2027-03-10 20:00+00', true);
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
values ('d6300000-0000-4000-8000-0000000000b1', 'd6300000-0000-4000-8000-0000000000e1', '2027-03-10', 'missed', 3, 0, 0);

select set_config('request.jwt.claims', '{"sub":"d6300000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select public.add_free_day('d6300000-0000-4000-8000-0000000000b1', '2027-03-10', 'Eid');
reset role;

select is((select status::text from public.day_results where user_id = 'd6300000-0000-4000-8000-0000000000e1' and day = '2027-03-10'),
  'free', 'her already-closed day becomes free');
select is((select count(*)::int from public.audit_log where action = 'day.corrected' and target_id = 'd6300000-0000-4000-8000-0000000000e1'),
  1, 'and the correction is in the audit log');

select * from finish();
rollback;
