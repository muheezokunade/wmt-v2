-- WHATSAPP-NUMBERS (897500): an admin sees the confirmed number, else the Join form's, else the one moved from the old app.
-- Neither of the last two is ever a yes to WhatsApp reminders. Made-up people only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(38);
set local wmt.test_now = '2027-03-01T09:00:00Z';

create function pg_temp.u(p text) returns uuid language sql as $$ select ('89750000-0000-4000-8000-0000000000' || p)::uuid $$;
create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.number(p text) returns text language sql as $$
  select public.member_whatsapp('89750000-0000-4000-8000-0000000000a0', pg_temp.u(p)) ->> 'whatsapp' $$;

-- The owner (01), an admin (02); members: 11 confirmed, 12 Join form and moved, 13 moved only, 14 nothing,
-- 15 Join form in another group only, 16 asked but never confirmed (and a Join form).
insert into auth.users (id, email) select pg_temp.u(x), 'wn-' || x || '@example.test'
  from unnest(array['01','02','11','12','13','14','15','16']) x;
update public.profiles set first_name = 'Made-up' where id in (select pg_temp.u(x) from unnest(array['01','02','11','12','13','14','15','16']) x);
insert into public.spaces (id, slug, name) values
  ('89750000-0000-4000-8000-0000000000a0', 'wn-space', 'Made-up group'),
  ('89750000-0000-4000-8000-0000000000b0', 'wn-other', 'Another made-up group');
insert into public.memberships (space_id, user_id, role)
select '89750000-0000-4000-8000-0000000000a0', pg_temp.u(x), (case x when '01' then 'owner' when '02' then 'admin' else 'member' end)::public.space_role
  from unnest(array['01','02','11','12','13','14','15','16']) x;

insert into public.whatsapp_contacts (user_id, phone, verified_at) values (pg_temp.u('11'), '+2348000000011', now());
insert into public.whatsapp_contacts (user_id, phone) values (pg_temp.u('16'), '+2348000000016');
insert into public.website_registrations (space_id, season, first_name, email, whatsapp, focus) values
  ('89750000-0000-4000-8000-0000000000a0', 'wn-season', 'Made-up', 'wn-11@example.test', '0801 111 1111', '{faith}'),
  ('89750000-0000-4000-8000-0000000000a0', 'wn-season', 'Made-up', 'WN-12@Example.test', '0802 222 2222', '{faith}'),
  ('89750000-0000-4000-8000-0000000000b0', 'wn-season', 'Made-up', 'wn-15@example.test', '0805 555 5555', '{faith}'),
  ('89750000-0000-4000-8000-0000000000a0', 'wn-season', 'Made-up', 'wn-16@example.test', '0806 666 6666', '{faith}'),
  ('89750000-0000-4000-8000-0000000000a0', 'wn-season', 'Made-up', 'wn-14@example.test', 'not a number', '{faith}');
insert into private.moved_whatsapp (user_id, phone, source) values
  (pg_temp.u('12'), '+2348120000012', 'old_app_whatsapp'),
  (pg_temp.u('13'), '+2348130000013', 'old_app_onboarding_phone');

-- 1. Numbers as people write them.
select is(private.whatsapp_e164('0803 123 4567'), '+2348031234567', '080… as Nigerians write it');
select is(private.whatsapp_e164('2348031234567'), '+2348031234567', '234… without the plus');
select is(private.whatsapp_e164('(0803)-123-4567'), '+2348031234567', 'with brackets and dashes');
select is(private.whatsapp_e164('0044 20 7946 0958'), '+442079460958', '00… abroad');
select is(private.whatsapp_e164('+1 415 555 0100'), '+14155550100', 'already international');
select is(private.whatsapp_e164('8031234567'), '+2348031234567', 'ten digits with the first 0 missing');
select is(private.whatsapp_e164('+234 (0) 803 123 4567'), '+2348031234567', '+234 with a 0 kept in brackets');
select is(private.whatsapp_e164('+2348031234567'), '+2348031234567', '+234 and ten digits, as most are');
select is(private.whatsapp_e164('08031234567 / 08097654321 (WhatsApp)'), '+2348097654321', 'two in one box: the one marked WhatsApp');
select is(private.whatsapp_e164('WhatsApp: 0809 765 4321, calls 0803 123 4567'), '+2348097654321', 'marked first, in words');
select is(private.whatsapp_e164('08031234567, 08097654321'), '+2348031234567', 'two unmarked: the first');
select is(private.whatsapp_e164('none / 0809 765 4321'), '+2348097654321', 'else the first that can be read');
select is(private.whatsapp_e164('0803 123 4567 or 0809 765 4321'), '+2348031234567', 'written with "or"');
select is(private.whatsapp_e164('n/a'), null, 'n/a: none');
select is(private.whatsapp_e164('12345'), null, 'too short: none');
select is(private.whatsapp_e164(null), null, 'nothing: none');

-- 2. No app role reaches the moved numbers.
select pg_temp.as_user(pg_temp.u('13'));
select throws_ok($$ select * from private.moved_whatsapp $$, '42501', null, 'the member can''t read the table, even their own row');
reset role;
select pg_temp.as_user(pg_temp.u('01'));
select throws_ok($$ select * from private.moved_whatsapp $$, '42501', null, 'nor the owner');
reset role;
set local role service_role;
select throws_ok($$ select * from private.moved_whatsapp $$, '42501', null, 'nor the service role');
reset role;

-- 3. What the admin sees, in order.
select pg_temp.as_user(pg_temp.u('02'));
select is(pg_temp.number('11'), '+2348000000011', 'confirmed first, before the Join form');
select is(pg_temp.number('12'), '+2348022222222', 'then the Join form, by the account''s email in any case, in international form');
select is(pg_temp.number('13'), '+2348130000013', 'then the moved one');
select is(pg_temp.number('14'), null, 'a Join form number that can''t be read is passed over: no number');
select is(pg_temp.number('15'), null, 'another group''s Join form doesn''t count');
select is(pg_temp.number('16'), '+2348066666666', 'a number asked for but never confirmed isn''t shown; the Join form''s is');
reset role;
select is((select count(*)::int from public.audit_log where actor_id = pg_temp.u('02') and action = 'member.whatsapp_shown'), 6, 'each look is logged, as before');
select is((select count(*)::int from public.audit_log where actor_id = pg_temp.u('02') and action = 'member.whatsapp_shown' and details::text like '%+234%'), 0, 'never with the number');
select pg_temp.as_user(pg_temp.u('02'));
select is((public.member_whatsapp('89750000-0000-4000-8000-0000000000a0', pg_temp.u('13')) ->> 'left_today')::int, 13, 'the admin''s 20 a day still counts down');
reset role;

-- 4. Never a yes to reminders: a deadline reminder for 12 and 13 queues no WhatsApp message, and nothing sends to them.
update public.platform_flags set enabled = true where key = 'whatsapp_messages';
insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key, send_after)
select '89750000-0000-4000-8000-0000000000a0', pg_temp.u(x), 'deadline', 'Made-up reminder', 'Due at 9am.', '/today', 'wn-' || x, private.rules_now()
  from unnest(array['11','12','13','16']) x;
select is((select count(*)::int from public.whatsapp_messages where user_id = pg_temp.u('11') and template = 'reminder'), 1, 'the confirmed number gets the reminder, as before');
select is((select count(*)::int from public.whatsapp_messages where user_id in (pg_temp.u('12'), pg_temp.u('13'), pg_temp.u('16'))), 0, 'a Join-form or moved number gets nothing');
select is((select count(*)::int from public.claim_whatsapp(50) c where c::text like '%+23480222%' or c::text like '%+23481300%' or c::text like '%+23480666%'), 0, 'and the sender is never handed one');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'private') and p.prosrc ~ 'moved_whatsapp'
              and p.proname not in ('member_whatsapp', 'export_my_data', 'admin_members')), 0, 'only the admin look, the owner''s Members list and Download my data read the moved numbers');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'private') and p.prosrc ~ 'whatsapp_messages'
              and (p.prosrc ~ 'moved_whatsapp' or p.prosrc ~ 'website_registrations')), 0, 'nothing that queues or sends a message reads either');
update public.platform_flags set enabled = false where key = 'whatsapp_messages';

-- 5. The member's own: in Download my data; gone with the account.
select pg_temp.as_user(pg_temp.u('13'));
select is(public.export_my_data() #>> '{moved_whatsapp,0,phone}', '+2348130000013', 'the moved number is in Download my data');
select is(public.export_my_data() #>> '{moved_whatsapp,0,source}', 'old_app_onboarding_phone', 'with where it came from');
reset role;
select pg_temp.as_user(pg_temp.u('14'));
select is(public.export_my_data() -> 'moved_whatsapp', '[]'::jsonb, 'no moved number: an empty list');
reset role;
delete from auth.users where id = pg_temp.u('13');
select is((select count(*)::int from private.moved_whatsapp where user_id = pg_temp.u('13')), 0, 'deleting the account deletes the moved number');
select is((select count(*)::int from private.moved_whatsapp where user_id = pg_temp.u('12')), 1, 'and no one else''s');

select * from finish();
rollback;
