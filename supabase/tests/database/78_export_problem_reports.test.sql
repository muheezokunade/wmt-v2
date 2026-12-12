-- G-10a, Dec-58: "Download my data" holds the member's own problem reports and extension requests,
-- and nobody else's. Own rows only (F-09); rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(3);

insert into auth.users (id, email) values
  ('f7800000-0000-4000-8000-0000000000e1', 'p78-me@example.test'),
  ('f7800000-0000-4000-8000-0000000000e2', 'p78-other@example.test');
insert into public.spaces (id, slug, name) values ('f7800000-0000-4000-8000-0000000000a1', 'p78-export', 'Export');
insert into public.memberships (space_id, user_id)
select 'f7800000-0000-4000-8000-0000000000a1', u
  from unnest(array['f7800000-0000-4000-8000-0000000000e1', 'f7800000-0000-4000-8000-0000000000e2']::uuid[]) u;

-- Problem reports exist once Report a problem (20270221096000) is in.
do $$
begin
  if to_regclass('public.problem_reports') is not null then
    execute $q$insert into public.problem_reports (space_id, user_id, message) values
      ('f7800000-0000-4000-8000-0000000000a1', 'f7800000-0000-4000-8000-0000000000e1', 'Mine'),
      ('f7800000-0000-4000-8000-0000000000a1', 'f7800000-0000-4000-8000-0000000000e2', 'Not mine')$q$;
  end if;
end $$;

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

select pg_temp.act_as('f7800000-0000-4000-8000-0000000000e1');
create temp table x on commit drop as select public.export_my_data() as j;
reset role;

select ok((select j ? 'extension_requests' from x), 'the export has my extension requests (none yet)');
select ok(to_regclass('public.problem_reports') is null or (select j ? 'problem_reports' from x), 'and my problem reports');
select ok(to_regclass('public.problem_reports') is null or (select jsonb_path_query_array(j -> 'problem_reports', '$[*].message') = '["Mine"]'::jsonb from x),
  'only mine');

select * from finish();
rollback;
