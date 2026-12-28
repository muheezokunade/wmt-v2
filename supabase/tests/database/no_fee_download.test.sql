-- NO-FEE-DOWNLOAD (20270223013000): their own no-fee record is in Download my data, with the reason, and nobody else's;
-- who set it isn't. Made-up people only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(6);
create function pg_temp.u(p text) returns uuid language sql as $$ select ('13000000-0000-4000-8000-0000000000' || p)::uuid $$;
insert into auth.users (id, email) select pg_temp.u(x), 'nfd-' || x || '@example.test' from unnest(array['01','11','12']) x;
insert into public.spaces (id, slug, name) values (pg_temp.u('a0'), 'nfd-space', 'Made-up group');
insert into public.space_settings (space_id) values (pg_temp.u('a0'));
insert into public.memberships (space_id, user_id, role) values
  (pg_temp.u('a0'), pg_temp.u('01'), 'owner'), (pg_temp.u('a0'), pg_temp.u('11'), 'member'), (pg_temp.u('a0'), pg_temp.u('12'), 'member');
-- The owner marks 11 as not paying, through the app's own call.
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('01'), 'role', 'authenticated')::text, true);
set local role authenticated;
select public.set_fee_free(pg_temp.u('a0'), pg_temp.u('11'), true, 'Helps run the group''s classes.');
reset role;
create function pg_temp.export_of(p text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v := public.export_my_data();
  execute 'reset role';
  return v;
end $$;
grant execute on all functions in schema pg_temp to authenticated;
select is(jsonb_array_length(pg_temp.export_of('11') -> 'no_fee'), 1, 'their own no-fee record is in their download');
select is(pg_temp.export_of('11') #>> '{no_fee,0,reason}', 'Helps run the group''s classes.', 'with the owner''s reason');
select is(pg_temp.export_of('11') #>> '{no_fee,0,space_id}', pg_temp.u('a0')::text, 'and the group');
select ok(not (pg_temp.export_of('11') -> 'no_fee' -> 0) ? 'set_by', 'who set it isn''t theirs, so it isn''t given');
select is(pg_temp.export_of('12') -> 'no_fee', '[]'::jsonb, 'someone who pays as usual has none');
select ok(position(pg_temp.u('11')::text in (pg_temp.export_of('12'))::text) = 0, 'and nothing of anyone else''s');
select * from finish();
rollback;
