-- LAUNCH-NIGHT, 80 people: WMT as on production (paid plan with a trial, 2027 closed, one owner, one admin invite),
-- then the owner opens sign-ups. Synthetic accounts only, on a throwaway database (scripts/load/launch-night.sh).
\set ON_ERROR_STOP on
insert into public.spaces (slug, name) values ('wmt', 'We Move Tomorrow') on conflict (slug) do nothing;
insert into public.space_settings (space_id) select id from public.spaces where slug = 'wmt' on conflict do nothing;
update public.space_settings set open_seasons = array_remove(open_seasons, '2027');
update public.spaces set status = 'active', priced_at = coalesce(priced_at, '2026-12-01 00:00+00') where slug = 'wmt';
insert into public.member_plans (space_id, name, amount_kobo, trial_days)
select id, 'Monthly', 500000, 10 from public.spaces where slug = 'wmt'
 and not exists (select 1 from public.member_plans p where p.space_id = spaces.id and p.active);
insert into auth.users (id, email) values
  ('1a000000-0000-4000-8000-0000000000e1', 'launch-owner@example.test'),
  ('1a000000-0000-4000-8000-0000000000e2', 'launch-admin@example.test');
insert into public.memberships (space_id, user_id, role) values
  ((select id from public.spaces where slug = 'wmt'), '1a000000-0000-4000-8000-0000000000e1', 'owner'),
  ((select id from public.spaces where slug = 'wmt'), '1a000000-0000-4000-8000-0000000000e2', 'admin');
insert into public.invites (space_id, code, created_by)
select id, 'launch-night-invite', '1a000000-0000-4000-8000-0000000000e2' from public.spaces where slug = 'wmt';

-- 30 Dec, 20:30 Lagos: the owner opens sign-ups.
select set_config('wmt.test_now', '2026-12-30 19:30+00', false);
select set_config('request.jwt.claims', '{"sub":"1a000000-0000-4000-8000-0000000000e1","role":"authenticated","aal":"aal2"}', false);
set role authenticated;
select public.set_season_open('2027', true) as opened;
reset role;
