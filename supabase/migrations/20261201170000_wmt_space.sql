-- F-10: the WMT Space, with the rules 07 App Spec states (C1, C5, C6, C19) as its settings.
-- docs/spaces/wmt-settings.md maps every rule to the column below, or to the task that owns it.
--
-- Runs on staging and production. On staging a 'wmt' Space was made by hand for the F-06
-- check, so both inserts upsert by slug / space_id and leave existing invites and members alone.

-- Settings the missed-day flow (D-05) and the day engine (D-03) read, not in F-05 yet.
alter table public.space_settings
  add column miss_notes_due_time time not null default '09:00',            -- reflection and buddy notes, member's time (C5)
  add column reflection_note_min_seconds smallint not null default 300     -- at least 5 minutes (C5)
    check (reflection_note_min_seconds between 60 and 900),
  add column buddy_note_min_seconds smallint not null default 120          -- at least 2 minutes (C5)
    check (buddy_note_min_seconds between 30 and 900),
  add column blocked_day_is_missed boolean not null default true;          -- DEC-21

-- The owner may change these too (F-05 grants are per column).
grant update (miss_notes_due_time, reflection_note_min_seconds, buddy_note_min_seconds, blocked_day_is_missed)
  on public.space_settings to authenticated;

insert into public.spaces (slug, name)
values ('wmt', 'We Move Tomorrow')
on conflict (slug) do update set name = excluded.name, status = 'active';

insert into public.space_settings as s (
  space_id,
  default_time_zone, use_member_time_zone,
  lock_time, daily_standard_pct, non_negotiable_miss_is_missed_day, blocked_day_is_missed,
  miss_reflection_note, miss_buddy_note, miss_notes_due_time,
  reflection_note_min_seconds, buddy_note_min_seconds,
  miss_pledge_kobo, miss_pledge_due_hours,
  leave_credits_per_month, leave_credits_max, standin_pardon,
  membership_fee_kobo, trial_days,
  module_community, module_quran, module_courses, module_money,
  module_seasons, module_shop, module_certificates
)
select
  id,
  'Africa/Lagos', true,         -- each member's own zone, default Lagos (C1, DEC-19)
  '23:00', 80, true, true,      -- 11pm cutoff, 80% on track, non-negotiable miss fails the day (C1), blocked day is a miss (DEC-21)
  true, true, '09:00',          -- reflection and buddy voice notes by 9am member's time (C5)
  300, 120,                     -- 5-minute reflection, 2-minute buddy note (C5)
  500000, 72,                   -- NGN 5,000 donation within 72 hours (C5), in kobo
  1, 2, true,                   -- 1 leave credit a month, max 2; buddy stand-in pardon on (C6)
  500000, 10,                   -- NGN 5,000 a month, 10-day trial (C19)
  true, true, true, true,       -- every module on (01 Engineering Design 5.4)
  true, true, true
from public.spaces
where slug = 'wmt'
on conflict (space_id) do update set
  default_time_zone = excluded.default_time_zone,
  use_member_time_zone = excluded.use_member_time_zone,
  lock_time = excluded.lock_time,
  daily_standard_pct = excluded.daily_standard_pct,
  non_negotiable_miss_is_missed_day = excluded.non_negotiable_miss_is_missed_day,
  blocked_day_is_missed = excluded.blocked_day_is_missed,
  miss_reflection_note = excluded.miss_reflection_note,
  miss_buddy_note = excluded.miss_buddy_note,
  miss_notes_due_time = excluded.miss_notes_due_time,
  reflection_note_min_seconds = excluded.reflection_note_min_seconds,
  buddy_note_min_seconds = excluded.buddy_note_min_seconds,
  miss_pledge_kobo = excluded.miss_pledge_kobo,
  miss_pledge_due_hours = excluded.miss_pledge_due_hours,
  leave_credits_per_month = excluded.leave_credits_per_month,
  leave_credits_max = excluded.leave_credits_max,
  standin_pardon = excluded.standin_pardon,
  membership_fee_kobo = excluded.membership_fee_kobo,
  trial_days = excluded.trial_days,
  module_community = excluded.module_community,
  module_quran = excluded.module_quran,
  module_courses = excluded.module_courses,
  module_money = excluded.module_money,
  module_seasons = excluded.module_seasons,
  module_shop = excluded.module_shop,
  module_certificates = excluded.module_certificates;

insert into public.audit_log (space_id, action, target_table, target_id, details)
select id, 'space.seed', 'spaces', id, jsonb_build_object('task', 'F-10', 'source', '07 App Spec C1, C5, C6, C19')
from public.spaces
where slug = 'wmt';
