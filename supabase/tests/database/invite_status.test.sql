-- M-68: what the sign-in screen may know about an invite link, without signing in. Synthetic data only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(9);

insert into public.spaces (id, slug, name, status) values
  ('00000000-0000-0000-0000-0000000068aa', 'm68-open', 'M68 Open', 'active'),
  ('00000000-0000-0000-0000-0000000068bb', 'm68-shut', 'M68 Shut', 'suspended');
insert into public.invites (space_id, code, role, max_uses, use_count, expires_at, revoked_at) values
  ('00000000-0000-0000-0000-0000000068aa', 'm68-good',    'member', 5,    0, now() + interval '7 days', null),
  ('00000000-0000-0000-0000-0000000068aa', 'm68-expired', 'member', null, 0, now() - interval '1 minute', null),
  ('00000000-0000-0000-0000-0000000068aa', 'm68-revoked', 'member', null, 0, null, now()),
  ('00000000-0000-0000-0000-0000000068aa', 'm68-used',    'member', 1,    1, null, null),
  ('00000000-0000-0000-0000-0000000068bb', 'm68-shut',    'member', null, 0, null, null);

set local role anon;
select is(public.invite_status('m68-good'), '{"status": "ok", "name": "M68 Open"}'::jsonb, 'A working link: ok and the name, nothing else');
select is(public.invite_status('m68-expired'), '{"status": "invite_expired"}'::jsonb, 'An expired link, without the name');
select is(public.invite_status('m68-revoked'), '{"status": "invite_not_found"}'::jsonb, 'A stopped link reads as not found, as when joining');
select is(public.invite_status('m68-used'), '{"status": "invite_used_up"}'::jsonb, 'A used-up link');
select is(public.invite_status('m68-shut'), '{"status": "space_closed"}'::jsonb, 'A paused group, without the name');
select is(public.invite_status('no-such-code'), '{"status": "invite_not_found"}'::jsonb, 'A code that never was');
select is(public.invite_status(null), '{"status": "invite_not_found"}'::jsonb, 'No code');
select throws_ok('select code from public.invites', '42501', null, 'The invites themselves stay closed to visitors');
reset role;
select is((select use_count from public.invites where code = 'm68-good'), 0, 'Asking uses nothing up');

select * from finish();
rollback;
