-- JOIN-ANSWERS: the welcome starts with the name and focus given on the Join page. u1 saved a place; u2 has no place;
-- u3 has a name and a focus already; u4's place belongs to another email; u5 saved words the welcome doesn't know;
-- u6's email isn't confirmed.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(13);
create function pg_temp.u(n int) returns uuid language sql as $$ select ('2a000000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.s() returns uuid language sql as $$ select '2a000000-0000-4000-8000-0000000000a1'::uuid $$;
create function pg_temp.join(n int) returns text language sql as $$
  select private.join_membership(pg_temp.s(), pg_temp.u(n), 'member', '{}'::jsonb, null, null)
$$;
create function pg_temp.has(n int) returns text language sql as $$
  select coalesce(p.first_name, '-') || ' ' || coalesce((select o.step || ' ' || array_to_string(o.focus, ',') from public.onboarding o where o.space_id = pg_temp.s() and o.user_id = p.id), '-')
    from public.profiles p where p.id = pg_temp.u(n)
$$;
insert into auth.users (id, email, email_confirmed_at) values (pg_temp.u(1), 'JA-One@Example.test', now()), (pg_temp.u(2), 'ja-two@example.test', now()),
  (pg_temp.u(3), 'ja-three@example.test', now()), (pg_temp.u(4), 'ja-four@example.test', now()), (pg_temp.u(5), 'ja-five@example.test', now()),
  (pg_temp.u(6), 'ja-six@example.test', null);
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'ja-one', 'Answers');
insert into public.space_settings (space_id) values (pg_temp.s());
insert into public.website_registrations (space_id, season, first_name, email, whatsapp, focus, created_at) values
  (pg_temp.s(), '2096', 'Old', 'ja-one@example.test', '+2348012345678', array['Sleep'], now() - interval '1 year'),
  (pg_temp.s(), '2097', ' Hadiza ', 'ja-one@example.test', '+2348012345678', array['Study', 'Qur’an', 'Pray on time'], now()),
  (pg_temp.s(), '2097', 'Other', 'ja-three@example.test', '+2348012345678', array['Study'], now()),
  (pg_temp.s(), '2097', 'Someone', 'ja-not-four@example.test', '+2348012345678', array['Study'], now()),
  (pg_temp.s(), '2097', 'Six', 'ja-six@example.test', '+2348012345678', array['Study'], now()),
  (pg_temp.s(), '2097', 'Five', 'ja-five@example.test', '+2348012345678', array['Something new'], now());
update public.profiles set first_name = 'Mine' where id = pg_temp.u(3);
insert into public.onboarding (space_id, user_id, step, focus) values (pg_temp.s(), pg_temp.u(3), 3, array['career']);

select is(pg_temp.join(1), 'joined', 'u1 joins, signed in with capital letters in the email');
select is(pg_temp.has(1), 'Hadiza 1 salah,quran,study', 'name and focus are there, from the latest place, and step 1 is still to do');
select is(pg_temp.join(2), 'joined', 'u2 joins from an invite, with no place');
select is(pg_temp.has(2), '- -', 'and starts empty, as before');
select is(pg_temp.join(3), 'joined', 'u3 joins');
select is(pg_temp.has(3), 'Mine 3 career', 'what she already answered stays');
select is(pg_temp.join(4), 'joined', 'u4 joins');
select is(pg_temp.has(4), '- -', 'somebody else''s place is never used');
select is(pg_temp.join(5), 'joined', 'u5 joins');
select is(pg_temp.has(5), 'Five -', 'words the welcome doesn''t know are left out');
select is(pg_temp.join(6), 'joined', 'u6 joins, with an email nobody has confirmed');
select is(pg_temp.has(6), '- -', 'and gets nothing from the place saved with it');
select ok(not has_function_privilege('authenticated', 'private.fill_from_place(uuid,uuid)', 'execute'), 'nobody can call it from outside');
select * from finish();
rollback;
