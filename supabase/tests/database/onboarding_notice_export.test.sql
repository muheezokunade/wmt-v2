-- ONBOARDING-NOTICE-EXPORT (Reviewer, #830 29 Dec 12:00): Download my data carries the member's own onboarding notices, and
-- nobody else's. Made-up accounts only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(4);

insert into public.spaces (slug, name) values ('wmt', 'We Move Tomorrow') on conflict (slug) do nothing;
insert into auth.users (id, email) values
  ('0b100000-0000-4000-8000-000000000001', 'onbx-1@example.test'),
  ('0b100000-0000-4000-8000-000000000002', 'onbx-2@example.test');
insert into public.memberships (space_id, user_id)
select id, u from public.spaces, unnest(array['0b100000-0000-4000-8000-000000000001', '0b100000-0000-4000-8000-000000000002']::uuid[]) u where slug = 'wmt';
insert into private.onboarding_notices (space_id, user_id, kind, made_at, next_try_at, status, sent_at)
select s.id, x.u, x.kind, timestamptz '2027-01-02 09:00+00', timestamptz '2027-01-02 09:00+00', x.status, x.sent
  from public.spaces s, (values ('0b100000-0000-4000-8000-000000000001'::uuid, 'joined', 'sent', timestamptz '2027-01-02 09:01+00'),
                                ('0b100000-0000-4000-8000-000000000001'::uuid, 'stuck', 'waiting', null::timestamptz),
                                ('0b100000-0000-4000-8000-000000000002'::uuid, 'joined', 'pretend', timestamptz '2027-01-02 09:02+00')) x (u, kind, status, sent)
 where s.slug = 'wmt';

select set_config('request.jwt.claims', json_build_object('sub', '0b100000-0000-4000-8000-000000000001', 'role', 'authenticated')::text, true);
set local role authenticated;
create temp table x1 on commit drop as select public.export_my_data() as d;
reset role;
select is((select jsonb_array_length(d -> 'onboarding_notices') from x1), 2, 'EXPORT: their two notices');
select is((select string_agg(e ->> 'kind' || ' ' || (e ->> 'status'), ', ' order by e ->> 'kind') from x1, jsonb_array_elements(d -> 'onboarding_notices') e),
  'joined sent, stuck waiting', 'EXPORT: kind and status');
select is((select string_agg(k, ',' order by k) from x1, jsonb_array_elements(d -> 'onboarding_notices') e, jsonb_object_keys(e) k where e ->> 'kind' = 'joined'),
  'kind,made_at,sent_at,status', 'EXPORT: kind, when, status and when sent; nothing else (no error text, no ids)');
select ok(not exists (select 1 from x1, jsonb_array_elements(d -> 'onboarding_notices') e where e ->> 'status' = 'pretend'), 'EXPORT: nobody else''s');

select * from finish();
rollback;
