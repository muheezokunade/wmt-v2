-- F-10 done when: the space_settings row for WMT matches the rulebook (07 App Spec C1, C5, C6, C19).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(24);

select results_eq(
  $$ select name, status from public.spaces where slug = 'wmt' $$,
  $$ values ('We Move Tomorrow'::text, 'active'::text) $$,
  'the WMT Space exists and is active');

create temp view wmt as
  select ss.* from public.space_settings ss join public.spaces sp on sp.id = ss.space_id where sp.slug = 'wmt';

select is((select count(*) from wmt), 1::bigint, 'WMT has one settings row');

-- C1: the daily loop
select is((select use_member_time_zone from wmt), true, 'C1/DEC-19: each member''s own time zone');
select is((select default_time_zone from wmt), 'Africa/Lagos', 'C1/DEC-19: default zone Africa/Lagos');
select is((select lock_time from wmt), '23:00'::time, 'C1: cutoff 11pm member''s time');
select is((select daily_standard_pct from wmt), 80::smallint, 'C1: 80% or more is on track');
select is((select non_negotiable_miss_is_missed_day from wmt), true, 'C1: missing a non-negotiable fails the day');
select is((select blocked_day_is_missed from wmt), true, 'C1/DEC-21: every blocked day is a missed day');

-- C5: a missed day
select is((select miss_reflection_note from wmt), true, 'C5: reflection voice note after a miss');
select is((select reflection_note_min_seconds from wmt), 300::smallint, 'C5: reflection at least 5 minutes');
select is((select miss_buddy_note from wmt), true, 'C5: buddy voice note after a miss');
select is((select buddy_note_min_seconds from wmt), 120::smallint, 'C5: buddy note at least 2 minutes');
select is((select miss_notes_due_time from wmt), '09:00'::time, 'C5: both notes due 9am member''s time');
select is((select miss_pledge_kobo from wmt), 500000::bigint, 'C5: NGN 5,000 donation');
select is((select miss_pledge_due_hours from wmt), 72::smallint, 'C5: donation within 72 hours of the cutoff');

-- C6: leave and pardons
select is((select leave_credits_per_month from wmt), 1::smallint, 'C6: one leave credit a month');
select is((select leave_credits_max from wmt), 2::smallint, 'C6: at most 2 credits held');
select is((select standin_pardon from wmt), true, 'C6: buddy stand-in pardon is on');

-- C19: membership
select is((select membership_fee_kobo from wmt), 500000::bigint, 'C19: NGN 5,000 a month');
select is((select trial_days from wmt), 10::smallint, 'C19: 10-day free trial');

-- 01 Engineering Design 5.4: every module on for WMT
select is(
  (select module_community and module_quran and module_courses and module_money
          and module_seasons and module_shop and module_certificates from wmt),
  true, '01 5.4: every module is on');

select ok(
  exists (select 1 from public.audit_log a join public.spaces s on s.id = a.space_id
           where s.slug = 'wmt' and a.action = 'space.seed'),
  'the seed is in the audit log');

-- The owner can change the new columns; members cannot (F-05 policies still apply).
select ok(
  not has_column_privilege('authenticated', 'public.space_settings', 'miss_notes_due_time', 'update'),
  'AUD2-07: nobody signed in updates the settings directly (owners use save_owner_settings)');
select ok(
  not has_column_privilege('anon', 'public.space_settings', 'miss_notes_due_time', 'select'),
  'anon still has nothing');

select * from finish();
rollback;
