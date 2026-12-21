-- EVENTS (#27, Reviewer 20 Dec): reusable events. Anyone reads published events without the Meet and WhatsApp
-- links; only the Worker (service_role) registers, and only for a published, open event that hasn't ended; the links
-- and a calendar token come back only from registering; owners and admins of the event's Space, after their second
-- sign-in step, create, edit, publish, close and read registrations. Synthetic data only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(39);

insert into public.spaces (slug, name) select 'wmt', 'We Move Tomorrow' where not exists (select 1 from public.spaces where slug = 'wmt');
insert into auth.users (id, email) values
  ('65e70000-0000-4000-8000-0000000000a1', 'events-admin@example.test'),
  ('65e70000-0000-4000-8000-0000000000b1', 'events-member@example.test'),
  ('65e70000-0000-4000-8000-0000000000c1', 'events-other@example.test');
insert into public.spaces (id, slug, name) values ('65e70000-0000-4000-8000-000000000002', 'events-other', 'Events other, disposable');
insert into public.memberships (space_id, user_id, role)
select s.id, u.id::uuid, u.role::public.space_role
  from public.spaces s, (values ('65e70000-0000-4000-8000-0000000000a1', 'admin'), ('65e70000-0000-4000-8000-0000000000b1', 'member')) u (id, role)
 where s.slug = 'wmt';
insert into public.memberships (space_id, user_id, role)
values ('65e70000-0000-4000-8000-000000000002', '65e70000-0000-4000-8000-0000000000c1', 'owner');

-- Synthetic events in the WMT Space: one open, one later, one draft, one closed, one ended.
delete from public.events;
insert into public.events (key, space_id, title, starts_at, ends_at, meet_link, whatsapp_link, status, published)
select k, s.id, t, now() + st, now() + st + interval '1 hour', 'https://meet.example.test/' || k,
       'https://chat.whatsapp.com/AAAAAAAAAAAAAAAAAA', v.stat, v.pub
  from public.spaces s,
       (values ('evt-open', 'Open night', interval '2 days', 'open', true),
               ('evt-later', 'Later webinar', interval '40 days', 'open', true),
               ('evt-draft', 'Draft', interval '3 days', 'draft', false),
               ('evt-closed', 'Closed', interval '1 day', 'closed', true),
               ('evt-ended', 'Ended', interval '-3 hours', 'open', true)) v (k, t, st, stat, pub)
 where s.slug = 'wmt';

create function pg_temp.act_as(p_user uuid, p_aal text default 'aal2') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.reg(p_email text, p_first text default 'Aisha', p_phone text default '+2348012345678',
  p_event text default 'evt-open') returns jsonb language sql as $$
  select public.register_event(p_event, p_first, p_email, p_phone, true, false)
$$;

-- Who can touch what.
select ok(not has_table_privilege('anon', 'public.events', 'select') and not has_table_privilege('authenticated', 'public.events', 'select')
          and not has_table_privilege('authenticated', 'public.events', 'insert') and not has_table_privilege('authenticated', 'public.events', 'update'),
  'EVENTS: no direct table access to events for anon or members (the links live there)');
select ok(not has_table_privilege('anon', 'public.event_registrations', 'select')
          and not has_table_privilege('authenticated', 'public.event_registrations', 'select')
          and not has_table_privilege('authenticated', 'public.event_registrations', 'insert'),
  'EVENTS: no direct table access to registrations');
select ok(not has_function_privilege('anon', 'public.register_event(text,text,text,text,boolean,boolean)', 'execute')
          and not has_function_privilege('authenticated', 'public.register_event(text,text,text,text,boolean,boolean)', 'execute'),
  'EVENTS: only the rate-limited Worker registers (not anon, not members)');
select ok(has_function_privilege('service_role', 'public.register_event(text,text,text,text,boolean,boolean)', 'execute')
          and has_function_privilege('service_role', 'public.event_calendar(text,uuid)', 'execute'),
  'EVENTS: the Worker can register and read a calendar for a token');
select ok(not has_function_privilege('anon', 'public.event_calendar(text,uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.event_calendar(text,uuid)', 'execute'),
  'EVENTS: nobody else reads a calendar with its links');
select ok(has_function_privilege('anon', 'public.event_page(text)', 'execute') and has_function_privilege('anon', 'public.next_event()', 'execute')
          and has_function_privilege('anon', 'public.public_events(integer)', 'execute'),
  'EVENTS: anyone can read published events');
select ok(not has_function_privilege('anon', 'public.admin_events()', 'execute')
          and not has_function_privilege('anon', 'public.admin_save_event(text,jsonb)', 'execute')
          and not has_function_privilege('anon', 'public.admin_set_event(text,boolean,text)', 'execute')
          and not has_function_privilege('anon', 'public.admin_event_registrations(text)', 'execute'),
  'EVENTS: anon reaches none of the admin functions');

-- What the public sees: never the links.
set local role anon;
select is(public.next_event() ->> 'key', 'evt-open', 'EVENTS: the next event is the soonest published, open one that hasn''t ended');
select is((select array_agg(x ->> 'key' order by ord) from jsonb_array_elements(public.public_events(3)) with ordinality t (x, ord)),
  array['evt-open', 'evt-later'], 'EVENTS: Upcoming leaves out drafts, closed and ended events');
select ok(not (public.event_page('evt-open') ? 'meet_link') and not (public.event_page('evt-open') ? 'whatsapp_link')
          and not (public.next_event() ? 'meet_link') and public.public_events(3)::text !~ 'meet\.example|chat\.whatsapp',
  'EVENTS: no Meet or WhatsApp link before registering');
select is(public.event_page('evt-draft'), null, 'EVENTS: an unpublished event has no page');
select is((public.event_page('evt-closed') ->> 'ended')::boolean, true, 'EVENTS: a closed event''s page says it has ended');
select is((public.event_page('evt-ended') ->> 'ended')::boolean, true, 'EVENTS: so does one whose time has passed');
select is((public.event_page('evt-open') ->> 'ended')::boolean, false, 'EVENTS: an open one hasn''t');
reset role;

-- Registering (as the Worker would).
select is((pg_temp.reg(' Aisha@Example.TEST ', '  Aisha   ') ->> 'meet_link'), 'https://meet.example.test/evt-open',
  'EVENTS: registering returns the Meet link');
select ok((pg_temp.reg('aisha@example.test') ->> 'whatsapp_link') like 'https://chat.whatsapp.com/%'
          and (pg_temp.reg('aisha@example.test') ->> 'token') ~ '^[0-9a-f-]{36}$',
  'EVENTS: and the WhatsApp link and a calendar token');
select is((select first_name || '|' || email || '|' || reminder_ok::text || contact_ok::text from public.event_registrations where event_key = 'evt-open'),
  'Aisha|aisha@example.test|truefalse', 'EVENTS: name trimmed, email lowercased, consents kept');
select is((pg_temp.reg('AISHA@example.test', 'Aishat', '+447700900123') ->> 'token'),
  (select calendar_token::text from public.event_registrations where email = 'aisha@example.test'),
  'EVENTS: registering again with the same email keeps the same token');
select is((select count(*)::int from public.event_registrations where event_key = 'evt-open'), 1, 'EVENTS: still one row for that email');
select is((select first_name || '|' || whatsapp from public.event_registrations where email = 'aisha@example.test'),
  'Aishat|+447700900123', 'EVENTS: and it holds the new details');
select throws_ok($$select pg_temp.reg('no-at-sign')$$, '22023', 'invalid_registration', 'EVENTS: a bad email is refused');
select throws_ok($$select pg_temp.reg('b@example.test', p_phone => '08012345678')$$, '22023', 'invalid_registration',
  'EVENTS: a WhatsApp number without its country code is refused (the page adds +234)');
select throws_ok($$select pg_temp.reg('c@example.test', p_first => '   ')$$, '22023', 'invalid_registration', 'EVENTS: a first name is needed');
select throws_ok($$select pg_temp.reg('d@example.test', p_event => 'evt-draft')$$, '22023', 'event_not_found', 'EVENTS: not for an unpublished event');
select throws_ok($$select pg_temp.reg('e@example.test', p_event => 'evt-closed')$$, '22023', 'event_closed', 'EVENTS: not for a closed event');
select throws_ok($$select pg_temp.reg('f@example.test', p_event => 'evt-ended')$$, '22023', 'event_closed', 'EVENTS: not once it has ended');

-- The calendar: only with the right token.
select is(public.event_calendar('evt-open', (select calendar_token from public.event_registrations where email = 'aisha@example.test')) ->> 'meet_link',
  'https://meet.example.test/evt-open', 'EVENTS: the calendar for a registration''s token has the links');
select is(public.event_calendar('evt-open', gen_random_uuid()), null, 'EVENTS: any other token gets nothing');
select is(public.event_calendar('evt-later', (select calendar_token from public.event_registrations where email = 'aisha@example.test')), null,
  'EVENTS: a token only opens its own event');

-- Admin: create, edit, publish, close, read.
select pg_temp.act_as('65e70000-0000-4000-8000-0000000000a1');
select is((public.admin_save_event('pre-ramadan-2027', jsonb_build_object(
    'title', 'Pre-Ramadan webinar', 'subline', 'An hour to get ready.', 'starts_at', (now() + interval '10 days')::text,
    'ends_at', (now() + interval '10 days 1 hour')::text, 'meet_link', 'https://meet.example.test/pr',
    'hero_image', 'gsn-dawn', 'scenes', '[]'::jsonb)) ->> 'status'), 'draft', 'EVENTS: an admin creates an event; it starts as a draft');
select throws_ok($$select public.admin_save_event('pre-ramadan-2027', '{"title": "x", "starts_at": "2027-02-02T10:00Z", "ends_at": "2027-02-01T10:00Z"}')$$,
  '22023', 'invalid_event', 'EVENTS: an end before the start is refused');
select throws_ok($$select public.admin_save_event('bad', jsonb_build_object('title', 'x', 'starts_at', now(), 'ends_at', now() + interval '1 hour',
    'scenes', '[{"title": "a", "text": "b", "image": "../x"}]'::jsonb))$$, '22023', 'invalid_event', 'EVENTS: a bad key or scene image is refused');
select is((public.admin_set_event('pre-ramadan-2027', true, 'open') ->> 'published')::boolean, true, 'EVENTS: and publishes and opens it');
select is((public.admin_set_event('evt-open', null, 'closed') ->> 'status'), 'closed', 'EVENTS: closing the first event');
select is((select count(*)::int from jsonb_array_elements(public.admin_events())), 6, 'EVENTS: the admin sees every event of the Space, drafts included');
select is((public.admin_event_registrations('evt-open') ->> 'count')::int, 1, 'EVENTS: and the registrations');
reset role;
set local role anon;
select is(public.next_event() ->> 'key', 'pre-ramadan-2027', 'EVENTS: once closed, the next open event takes its place');
reset role;

select pg_temp.act_as('65e70000-0000-4000-8000-0000000000a1', 'aal1');
select throws_ok($$select public.admin_set_event('evt-later', false)$$, '42501', 'not_allowed',
  'EVENTS: the same admin without the second sign-in step is refused');
reset role;
select pg_temp.act_as('65e70000-0000-4000-8000-0000000000c1');
select throws_ok($$select public.admin_event_registrations('evt-later')$$, '42501', 'not_allowed',
  'EVENTS: another Space''s owner is refused (a member would be too)');
reset role;

select * from finish();
rollback;
