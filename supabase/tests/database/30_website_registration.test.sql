begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(7);
select ok(not has_function_privilege('anon', 'public.register_website_season(text,text,text,text,text[],text)', 'execute'),
  'Visitors cannot write directly to the registration RPC');
select ok(not has_function_privilege('authenticated', 'public.register_website_season(text,text,text,text,text[],text)', 'execute'),
  'Members also go through the registration Worker');
set local role service_role;
select lives_ok($$select public.register_website_season('2027','Aisha',' Aisha@Example.test ','+2348012345678',array['Study'])$$,
  'The rate-limited Worker can submit a registration');
select lives_ok($$select public.register_website_season('2027','Different','aisha@example.test','+2348010000000',array['Career'])$$,
  'A retry does not disclose whether that email was used');
select throws_ok($$select public.register_website_season('2027','Aisha','aisha@example.test','08012345678',array['Study'])$$,
  '22023','invalid_registration','The API accepts canonical phone numbers only');
reset role;
set local role anon;
select throws_ok($$select email from public.website_registrations$$,'42501',null,'Visitors cannot read registrations');
reset role;
select results_eq($$select first_name,email from public.website_registrations where email='aisha@example.test'$$,
  $$values ('Aisha'::text,'aisha@example.test'::text)$$,'Retries preserve the original entry');
select * from finish();
rollback;
