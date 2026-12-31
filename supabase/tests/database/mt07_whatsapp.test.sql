-- MT-07: WhatsApp reminders. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(44);
-- The switch may be on in a restored copy. Only there is "made switched off" skipped: a fresh database has no people, and still checks it.
select set_config('wmt.live_on', (exists (select 1 from public.profiles) and enabled)::text, true) from public.platform_flags where key = 'whatsapp_messages';
set local wmt.test_now = '2027-03-01T09:00:00Z';

insert into auth.users (id, email) values ('d0700000-0000-4000-8000-000000000001', 'mt07-a@example.test'), ('d0700000-0000-4000-8000-000000000002', 'mt07-b@example.test');
insert into public.profiles (id, first_name) values ('d0700000-0000-4000-8000-000000000001', 'Amina'), ('d0700000-0000-4000-8000-000000000002', 'Bilal')
  on conflict (id) do update set first_name = excluded.first_name;
insert into public.spaces (id, slug, name) values ('d0700000-0000-4000-8000-0000000000aa', 'mt07-space', 'MT07');
create function pg_temp.sign_in(n text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'd0700000-0000-4000-8000-00000000000' || n, 'role', 'authenticated')::text, true);
  set local role authenticated; end $$;
create function pg_temp.remind(n text, k text, key text) returns void language sql as $$
  insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key, send_after)
  values ('d0700000-0000-4000-8000-0000000000aa', ('d0700000-0000-4000-8000-00000000000' || n)::uuid, k, 'Voice note due', 'Due at 9am.', '/today', key, private.rules_now()) $$;
create function pg_temp.code(n text) returns text language sql security definer as $$
  select fields[1] from public.whatsapp_messages where user_id = ('d0700000-0000-4000-8000-00000000000' || n)::uuid and template = 'verify_number' and status = 'queued' order by created_at desc limit 1 $$;

select case when current_setting('wmt.live_on') = 'true' then skip('mt07_whatsapp: whatsapp_messages has been switched on since it was made', 1) else
  is((select enabled from public.platform_flags where key = 'whatsapp_messages'), false, 'MT-07: it starts switched off') end;
update public.platform_flags set enabled = false where key = 'whatsapp_messages';
select ok(exists (select 1 from public.platform_flags where key = 'move_me'), 'MT-07: the other switches are still there');
select lives_ok($$ insert into public.platform_flags (key, enabled, reason) values ('payments_checkout', false, 'MT-07 test row') on conflict (key) do nothing $$, 'MT-07: and still allowed');
select pg_temp.sign_in('1');
select is(public.my_whatsapp(), '{"open": false, "phone": null, "status": "off"}'::jsonb, 'MT-07: off: Settings is told not to offer it');
select throws_ok($$ select public.whatsapp_start('08031234567', true) $$, 'P0001', 'not_open', 'MT-07: off: nobody can ask for it');
reset role;

update public.platform_flags set enabled = true where key = 'whatsapp_messages';
select pg_temp.sign_in('1');
select throws_ok($$ select public.whatsapp_start('08031234567', false) $$, 'P0001', 'not_agreed', 'MT-07: she has to agree');
select throws_ok($$ select public.whatsapp_start('12345', true) $$, 'P0001', 'bad_phone', 'MT-07: a number that can''t be one is refused');
select lives_ok($$ select public.whatsapp_start('0803 123 4567', true) $$, 'MT-07: a Nigerian number as people write it');
select is(public.my_whatsapp() ->> 'phone', '+2348031234567', 'MT-07: kept in full international form');
select is(public.my_whatsapp() ->> 'status', 'waiting', 'MT-07: waiting for the code');
select throws_ok($$ select * from public.whatsapp_messages $$, '42501', null, 'MT-07: she can''t read the code anywhere but on the phone');
select throws_ok($$ select * from private.whatsapp_codes $$, '42501', null, 'MT-07: nor its hash');
select ok(public.export_my_data()::text not like '%verify_number%', 'MT-07: nor in Download my data');
select ok(public.export_my_data()::text like '%+2348031234567%', 'MT-07: but her number is in it');
select throws_ok($$ update public.whatsapp_contacts set verified_at = now() $$, '42501', null, 'MT-07: she can''t mark a number as hers');
reset role;

select pg_temp.remind('1', 'deadline', 'mt07-early');
select is((select count(*)::int from public.whatsapp_messages where notification_id is not null), 0, 'MT-07: no reminder goes to a number nobody has confirmed');
select is((select count(*)::int from public.claim_whatsapp(20)), 0, 'MT-07: nothing is sent with a template WhatsApp hasn''t approved');
update public.whatsapp_templates set approved = true;
select is((select array_agg(phone || ' ' || template) from public.claim_whatsapp(20)), array['+2348031234567 verify_number'], 'MT-07: the code goes to the number she gave');
select is((select count(*)::int from public.claim_whatsapp(20)), 0, 'MT-07: once, not twice');
create temp table sent as select id, fields[1] as code from public.whatsapp_messages where template = 'verify_number';
select public.report_whatsapp(jsonb_build_array(jsonb_build_object('id', (select id from sent), 'outcome', 'sent', 'provider_id', 'fake-1')));
select is((select status || cardinality(fields) from public.whatsapp_messages where template = 'verify_number'), 'sent0', 'MT-07: once sent, the code isn''t kept');
grant select on sent to authenticated;

select pg_temp.sign_in('1');
select is(public.whatsapp_confirm('not it'), false, 'MT-07: a wrong code is refused');
select is(public.whatsapp_confirm((select ' ' || code || ' ' from sent)), true, 'MT-07: the right one is taken, spaces and all');
select is(public.my_whatsapp() ->> 'status', 'on', 'MT-07: now it''s on');
select is(public.whatsapp_confirm((select code from sent)), false, 'MT-07: a code works once');
reset role;

select pg_temp.remind('1', 'deadline', 'mt07-1'); select pg_temp.remind('1', 'morning', 'mt07-2'); select pg_temp.remind('1', 'last_call', 'mt07-3'); select pg_temp.remind('2', 'deadline', 'mt07-4');
select is((select count(*)::int from public.whatsapp_messages where template = 'reminder'), 2, 'MT-07: deadlines and last calls only, and only to members who asked');
select is((select fields from public.whatsapp_messages where template = 'reminder' limit 1), array['Voice note due', 'Due at 9am.', 'https://app.wemovetomorrow.com/today'], 'MT-07: it says what the push says');
create temp table due as select * from public.claim_whatsapp(1);
select public.report_whatsapp((select jsonb_agg(jsonb_build_object('id', id, 'outcome', 'retry', 'error', 'busy')) from due));
select is((select m.status from public.whatsapp_messages m join due on due.id = m.id), 'queued', 'MT-07: a passing fault is tried again');
select ok((select m.send_after > private.rules_now() from public.whatsapp_messages m join due on due.id = m.id), 'MT-07: but not at once');
select is((select count(*)::int from public.claim_whatsapp(20)), 1, 'MT-07: the other goes meanwhile');
set local wmt.test_now = '2027-03-01T13:00:00Z';
select is((select count(*)::int from public.claim_whatsapp(20)), 0, 'MT-07: a reminder 3 hours late isn''t sent');
select is((select count(*)::int from public.whatsapp_messages where template = 'reminder' and status in ('queued', 'sending')), 0, 'MT-07: and nothing is left waiting');

select pg_temp.remind('1', 'deadline', 'mt07-5');
select is(public.whatsapp_stop('+2348031234567'), 1, 'MT-07: STOP is heard');
select is((select count(*)::int from public.claim_whatsapp(20)), 0, 'MT-07: and what was waiting isn''t sent');
select pg_temp.remind('1', 'deadline', 'mt07-6');
select is((select count(*)::int from public.whatsapp_messages where status = 'queued'), 0, 'MT-07: nor anything after');

-- Someone else now has that number.
select pg_temp.sign_in('2'); select public.whatsapp_start('+234 803 123 4567', true);
select is((select count(*)::int from public.whatsapp_contacts), 1, 'MT-07: a member sees only their own number');
reset role;
create temp table theirs as select pg_temp.code('2') as code; grant select on theirs to authenticated;
select pg_temp.sign_in('2');
select is(public.whatsapp_confirm((select code from theirs)), true, 'MT-07: whoever holds the phone can use its number');
select lives_ok($$ select public.whatsapp_start('+2348031234567', true) $$, 'MT-07: she can ask for another code');
select throws_ok($$ select public.whatsapp_start('+2348031234567', true) $$, 'PT429', null, 'MT-07: but one number isn''t sent codes over and over');
select is((select bool_or(public.whatsapp_confirm(lpad(n::text, 7, '0'))) from generate_series(1, 5) n), false, 'MT-07: five wrong guesses');
reset role;
truncate theirs; insert into theirs select pg_temp.code('2');
update public.platform_flags set enabled = false where key = 'whatsapp_messages';
select pg_temp.sign_in('2');
select throws_ok($$ select public.whatsapp_confirm((select code from theirs)) $$, 'P0001', 'not_open', 'MT-07: switched off again: nothing can be confirmed');
select lives_ok($$ select public.whatsapp_turn_off() $$, 'MT-07: but turning it off always works');
select is((select count(*)::int from public.whatsapp_contacts), 0, 'MT-07: and her number is gone');
reset role;
update public.platform_flags set enabled = true where key = 'whatsapp_messages';
select pg_temp.sign_in('1');
select throws_ok($$ select public.claim_whatsapp(1) $$, '42501', null, 'MT-07: members can''t claim messages');
select throws_ok($$ select public.whatsapp_stop('+2348031234567') $$, '42501', null, 'MT-07: nor stop someone else''s');
reset role;
select * from finish();
rollback;
