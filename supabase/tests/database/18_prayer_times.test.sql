-- G-17: a member sets their own prayer city and method; nobody else can.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(4);

insert into auth.users (id, email) values
  ('d1700000-0000-4000-8000-0000000000e1', 'g17-u1@example.test'),
  ('d1700000-0000-4000-8000-0000000000e2', 'g17-u2@example.test');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

select pg_temp.act_as('d1700000-0000-4000-8000-0000000000e1');
select lives_ok($$ update public.profiles set prayer_city = 'Abuja', prayer_country = 'Nigeria', prayer_method = 5
                    where id = 'd1700000-0000-4000-8000-0000000000e1' $$, 'a member sets her prayer city and method');
select results_eq($$ select prayer_city, prayer_method::int from public.profiles where id = 'd1700000-0000-4000-8000-0000000000e1' $$,
  $$ values ('Abuja', 5) $$, 'and they are kept');
select throws_ok($$ update public.profiles set prayer_method = 77 where id = 'd1700000-0000-4000-8000-0000000000e1' $$,
  '23514', null, 'only a real calculation method');
select is_empty($$ update public.profiles set prayer_city = 'Hacked' where id = 'd1700000-0000-4000-8000-0000000000e2' returning 1 $$,
  'nobody can change someone else''s');

select * from finish();
rollback;
