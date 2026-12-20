-- EVENTS-DESIGN (Muheez, 20 Dec): "N people are going" gives a count and first letters only, for published events;
-- scenes may carry up to six short chips and nothing else new. Synthetic data only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(10);

insert into public.spaces (slug, name) select 'wmt', 'We Move Tomorrow' where not exists (select 1 from public.spaces where slug = 'wmt');
delete from public.events;
insert into public.events (key, space_id, title, starts_at, ends_at, status, published)
select k, s.id, 'Design ' || k, now() + interval '2 days', now() + interval '2 days 1 hour', 'open', p
  from public.spaces s, (values ('design-open', true), ('design-draft', false)) v (k, p)
 where s.slug = 'wmt';
insert into public.event_registrations (event_key, first_name, email, whatsapp, created_at)
values ('design-open', 'aisha', 'a@example.test', '+2348012345678', now() - interval '5 minutes'),
       ('design-open', 'Bilal', 'b@example.test', '+447700900123', now() - interval '4 minutes'),
       ('design-open', 'Zainab', 'z@example.test', '+2348098765432', now() - interval '3 minutes'),
       ('design-open', 'Kareem', 'k@example.test', '+2348011111111', now() - interval '2 minutes'),
       ('design-open', 'Yusuf', 'y@example.test', '+2348022222222', now() - interval '1 minute'),
       ('design-draft', 'Hidden', 'h@example.test', '+2348033333333', now());

select ok(has_function_privilege('anon', 'public.event_going(text)', 'execute'), 'Visitors can read how many are going');

set local role anon;
select is(public.event_going('design-open') -> 'going', '5'::jsonb, 'The count is every registration for the event');
select is(public.event_going('design-open') -> 'initials', '["Y", "K", "Z", "B"]'::jsonb,
  'Initials are the first letter of the latest four first names, capitalised');
select ok(public.event_going('design-open')::text !~ '@|\+|Yusuf|Kareem', 'No name, email or number leaves the database');
select is(public.event_going('design-draft'), null, 'An unpublished event gives nothing');
select is(public.event_going('no-such-event'), null, 'An unknown event gives nothing');
select throws_ok($$select count(*) from public.event_registrations$$, '42501', null, 'Visitors still cannot read registrations');
reset role;

select ok(private.event_scenes_ok('[{"title": "Plan", "text": "", "image": "gsn-together", "chips": ["Faith", "Health", "Learning", "Work"]}]'),
  'A scene may show up to six short chips');
select ok(not private.event_scenes_ok('[{"title": "Plan", "text": "", "image": "gsn-together", "chips": ["1","2","3","4","5","6","7"]}]'),
  'More than six chips is refused');
select ok(not private.event_scenes_ok('[{"title": "Plan", "text": "", "image": "gsn-together", "link": "https://example.test"}]'),
  'Other new keys are still refused');

select * from finish();
rollback;
