-- GSN-2027 (#27, Reviewer 19 Dec 22:45): Goal-Setting Night registrations. Write-only through the Worker
-- (service_role), one row per email (registering again updates it), every field checked, and only owners and admins
-- of WMT, after their second sign-in step, can read the list. Synthetic data only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(22);

insert into public.spaces (slug, name) select 'wmt', 'We Move Tomorrow' where not exists (select 1 from public.spaces where slug = 'wmt');
insert into auth.users (id, email) values
  ('65a20000-0000-4000-8000-0000000000a1', 'gsn-admin@example.test'),
  ('65a20000-0000-4000-8000-0000000000b1', 'gsn-member@example.test'),
  ('65a20000-0000-4000-8000-0000000000c1', 'gsn-other@example.test');
insert into public.spaces (id, slug, name) values ('65a20000-0000-4000-8000-000000000002', 'gsn-other', 'GSN other, disposable');
insert into public.memberships (space_id, user_id, role)
select s.id, u.id::uuid, u.role::public.space_role
  from public.spaces s, (values ('65a20000-0000-4000-8000-0000000000a1', 'admin'), ('65a20000-0000-4000-8000-0000000000b1', 'member')) u (id, role)
 where s.slug = 'wmt';
insert into public.memberships (space_id, user_id, role)
values ('65a20000-0000-4000-8000-000000000002', '65a20000-0000-4000-8000-0000000000c1', 'owner');

create function pg_temp.act_as(p_user uuid, p_aal text default 'aal2') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.reg(p_email text, p_first text default 'Aisha', p_phone text default '+2348012345678',
  p_gender text default 'sister', p_pillars text[] default array['Faith', 'work'], p_event text default 'gsn-2027')
returns void language sql as $$
  select public.register_event(p_event, p_first, 'Bello', p_email, p_phone, p_gender, p_pillars, true, false)
$$;

-- Access: nobody but the Worker writes; nobody reads the table directly.
select ok(not has_function_privilege('anon', 'public.register_event(text,text,text,text,text,text,text[],boolean,boolean)', 'execute'),
  'GSN-2027: anon cannot call register_event (the page goes through the rate-limited Worker)');
select ok(not has_function_privilege('authenticated', 'public.register_event(text,text,text,text,text,text,text[],boolean,boolean)', 'execute'),
  'GSN-2027: signed-in members cannot call register_event either');
select ok(has_function_privilege('service_role', 'public.register_event(text,text,text,text,text,text,text[],boolean,boolean)', 'execute'),
  'GSN-2027: the Worker (service_role) can register');
select ok(not has_table_privilege('anon', 'public.event_registrations', 'select')
          and not has_table_privilege('authenticated', 'public.event_registrations', 'select')
          and not has_table_privilege('authenticated', 'public.event_registrations', 'insert'),
  'GSN-2027: no direct table access for anon or members');
select ok(not has_function_privilege('anon', 'public.admin_event_registrations(text)', 'execute'),
  'GSN-2027: anon cannot read the list');

-- Validation.
select lives_ok($$select pg_temp.reg(' Aisha@Example.TEST ', '  Aisha   ')$$, 'GSN-2027: a valid registration is saved');
select is((select first_name || '|' || email || '|' || array_to_string(pillars, ',') || '|' || reminder_ok::text || contact_ok::text
             from public.event_registrations where event_key = 'gsn-2027'),
  'Aisha|aisha@example.test|faith,work|truefalse', 'GSN-2027: names trimmed, email lowercased, pillars tidied');
select throws_ok($$select pg_temp.reg('no-at-sign')$$, '22023', 'invalid_registration', 'GSN-2027: a bad email is refused');
select throws_ok($$select pg_temp.reg('b@example.test', p_phone => '08012345678')$$, '22023', 'invalid_registration',
  'GSN-2027: a WhatsApp number without its country code is refused (the page adds +234)');
select throws_ok($$select pg_temp.reg('c@example.test', p_gender => 'other')$$, '22023', 'invalid_registration',
  'GSN-2027: brother or sister only');
select throws_ok($$select pg_temp.reg('d@example.test', p_pillars => array['faith', 'health', 'work'])$$, '22023', 'invalid_registration',
  'GSN-2027: at most two areas');
select throws_ok($$select pg_temp.reg('e@example.test', p_pillars => '{}')$$, '22023', 'invalid_registration',
  'GSN-2027: at least one area');
select throws_ok($$select pg_temp.reg('f@example.test', p_pillars => array['money'])$$, '22023', 'invalid_registration',
  'GSN-2027: only the four areas');
select throws_ok($$select pg_temp.reg('g@example.test', p_first => '   ')$$, '22023', 'invalid_registration',
  'GSN-2027: a first name is needed');
select throws_ok($$select pg_temp.reg('h@example.test', p_event => 'gsn-2026')$$, '22023', 'event_not_found',
  'GSN-2027: an unknown event is refused');

-- One per email: registering again updates the same row.
select lives_ok($$select pg_temp.reg('AISHA@example.test', 'Aishat', '+447700900123', 'sister', array['health'])$$,
  'GSN-2027: registering again with the same email (any case) works');
select is((select count(*)::int from public.event_registrations where event_key = 'gsn-2027'), 1, 'GSN-2027: still one row for that email');
select is((select first_name || '|' || whatsapp || '|' || array_to_string(pillars, ',') from public.event_registrations
            where email = 'aisha@example.test'), 'Aishat|+447700900123|health', 'GSN-2027: and it holds the new details');
select lives_ok($$select pg_temp.reg('zainab@example.test', 'Zainab')$$, 'GSN-2027: a second person registers');

-- Admin-only reading.
select pg_temp.act_as('65a20000-0000-4000-8000-0000000000a1');
select is((public.admin_event_registrations('gsn-2027') ->> 'count')::int, 2, 'GSN-2027: a WMT admin (second step done) sees both');
reset role;
select pg_temp.act_as('65a20000-0000-4000-8000-0000000000a1', 'aal1');
select throws_ok($$select public.admin_event_registrations('gsn-2027')$$, '42501', 'not_allowed',
  'GSN-2027: the same admin without the second sign-in step is refused');
reset role;
select pg_temp.act_as('65a20000-0000-4000-8000-0000000000b1');
select throws_ok($$select public.admin_event_registrations('gsn-2027')$$, '42501', 'not_allowed',
  'GSN-2027: a member is refused; so would be another Space''s owner');
reset role;

select * from finish();
rollback;
