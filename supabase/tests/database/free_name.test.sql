-- FREE-NAME: u1 is Fatima and u2 "fatima 2"; u3 asks; u4 saved a place as Fatima; u5's email isn't confirmed.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(12);
create function pg_temp.u(n int) returns uuid language sql as $$ select ('49000000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.free(n int, p text default null) returns text language plpgsql as $$
declare j jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
  j := case when p is null then public.free_name() else public.free_name(p) end;
  return coalesce((j ->> 'name') || ' > ' || (j ->> 'free'), '-');
end $$;
insert into auth.users (id, email, email_confirmed_at)
  select pg_temp.u(n), 'fn-' || n || '@example.test', case when n <> 5 then now() end from generate_series(1, 5) n;
insert into public.spaces (id, slug, name) values ('49000000-0000-4000-8000-0000000000a1', 'fn-one', 'Names');
insert into public.website_registrations (space_id, season, first_name, email, whatsapp, focus) values
  ('49000000-0000-4000-8000-0000000000a1', '2097', ' Fatimaqz ', 'fn-4@example.test', '+2348012345678', '{}'),
  ('49000000-0000-4000-8000-0000000000a1', '2097', 'Fatimaqz', 'fn-5@example.test', '+2348012345678', '{}');
update public.profiles set first_name = 'Fatimaqz' where id = pg_temp.u(1);

select is(pg_temp.free(3, 'Fatimaqz'), 'Fatimaqz > Fatimaqz 2', 'a taken name comes back with 2 after it');
update public.profiles set first_name = 'fatimaqz  2' where id = pg_temp.u(2);
select is(pg_temp.free(3, ' FATIMAQZ '), 'FATIMAQZ > FATIMAQZ 3', 'and 3 when somebody has that too, whatever the capitals or spaces');
select is(pg_temp.free(3, 'Fatimaqz Bello'), 'Fatimaqz Bello > Fatimaqz Bello', 'a free name is itself');
select is(pg_temp.free(1, 'Fatimaqz'), 'Fatimaqz > Fatimaqz', 'her own name is not taken from her');
select is(pg_temp.free(4), 'Fatimaqz > Fatimaqz 3', 'with no name given, it is the one from her saved place');
select is(pg_temp.free(5), '-', 'an email nobody has confirmed gets nothing from a place');
select is(pg_temp.free(3), '-', 'nor does somebody with no place');
select is(pg_temp.free(3, '   '), '-', 'an empty name has no answer');
update public.profiles set first_name = repeat('q', 40) where id = pg_temp.u(2);
select is(pg_temp.free(3, repeat('q', 40)), repeat('q', 40) || ' > ' || repeat('q', 38) || ' 2', 'a long name still fits in 40 letters');
select lives_ok(format('update public.profiles set first_name = %L where id = %L', repeat('q', 38) || ' 2', pg_temp.u(3)), 'and can be saved');
select ok(not has_function_privilege('anon', 'public.free_name(text)', 'execute'), 'nobody signed out can ask');
select set_config('request.jwt.claims', '', true);
select throws_ok('select public.free_name(''x'')', '42501', 'not signed in', 'even as the database owner, somebody has to be asking');
select * from finish();
rollback;
