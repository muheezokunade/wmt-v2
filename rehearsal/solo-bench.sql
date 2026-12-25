-- pgbench: one made-up member opens Today then the family page, signed in as themselves (rehearsal/solo-time.sql's calls).
\set n random(1, :members)
begin;
select set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated', 'aal', 'aal2')::text, true) from rehearsal.people where n = :n;
set local role authenticated;
select public.my_day((select id from public.spaces where slug = 'wmt')) is not null;
select public.family_space((select id from public.spaces where slug = 'wmt')) is not null;
commit;
