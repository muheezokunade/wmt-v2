begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(5);
set local role anon;
select lives_ok($$select public.register_website_season('2027','Aisha',' Aisha@Example.test ','+2348012345678',array['Study'])$$,
  'A visitor can sign up before making an account');
select lives_ok($$select public.register_website_season('2027','Different','aisha@example.test','+2348010000000',array['Career'])$$,
  'A retry does not disclose whether that email was used');
select throws_ok($$select public.register_website_season('2027','Aisha','aisha@example.test','08012345678',array['Study'])$$,
  '22023','invalid_registration','The API accepts canonical phone numbers only');
select throws_ok($$select email from public.website_registrations$$,'42501',null,'Visitors cannot read registrations');
reset role;
select results_eq($$select first_name,email from public.website_registrations where email='aisha@example.test'$$,
  $$values ('Aisha'::text,'aisha@example.test'::text)$$,'Retries preserve the original entry');
select * from finish();
rollback;
