-- public.export_my_data()
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261208090000_you_account.sql
--   20270102090000_money.sql
--   20270116090000_expand_member_data_export.sql
--   20270220091000_quran_ayahs.sql
--   20270220095000_export_activity.sql
--   20270221090000_quran_focus.sql
--   20270221098000_export_problem_reports.sql
--   20270221122000_f11_export_limit.sql
--   20270221490000_mt07_whatsapp.sql
--   20270221510000_g05_coin_shop.sql
--   20270221560000_gwr_weekly_review.sql
--   20270221710000_salah_loc_prayer_location.sql
--   20270221720000_notif_123.sql
--   20270221785000_card02_share_cards.sql
--   20270221890000_excused_periods.sql
--   20270221900000_pause_requests.sql
--   20270222000000_action_requests.sql
--   20270222060000_undo_missed_day.sql
--   20270222166000_deactivate_member.sql
--   20270222893000_coach.sql
--   20270222897500_whatsapp_numbers.sql
--   20270222997000_coach_reports.sql
--   20270222997500_prayers_apart.sql
--   20270222997595_payment_email.sql
--   20270222997596_focus_night.sql

CREATE OR REPLACE FUNCTION public.export_my_data()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_out jsonb := jsonb_build_object('exported_at', now(), 'account_id', v_user);
  v_rows jsonb;
  v_item record;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  -- F-11: 5 downloads an hour per member; past that, PT429 (HTTP 429) before any table is read.
  perform private.rate_limit_hit('data_export_member', v_user::text);
  -- (table, the condition that makes a row the member's own)
  for v_item in
    select * from (values
      ('profiles',              'id = $1'),
      ('memberships',           'user_id = $1'),
      ('onboarding',            'user_id = $1'),
      ('covenant_acceptances',  'user_id = $1'),
      ('goals',                 'owner_id = $1'),
      ('goal_revisions',        'goal_id in (select g.id from public.goals g where g.owner_id = $1)'),
      ('tasks',                 'owner_id = $1'),
      ('task_days',             'owner_id = $1'),          -- every tick
      ('day_results',           'user_id = $1'),
      ('miss_items',            'owner_id = $1'),          -- what the member owed
      ('member_stats',          'user_id = $1'),
      ('coin_ledger',           'user_id = $1'),
      ('xp_ledger',             'user_id = $1'),
      ('member_belts',          'user_id = $1'),
      ('certificates',          'user_id = $1'),
      ('leave_days',            'user_id = $1'),
      ('pauses',                'user_id = $1'),
      ('excused_periods',       'user_id = $1'),
      ('pause_requests',        'user_id = $1'),
      ('member_deactivations',  'user_id = $1'),
      ('action_requests',       'user_id = $1'),
      ('pardon_requests',       'member_id = $1'),         -- pardons for the member's own days
      ('pardon_votes',          'reviewer_id = $1'),       -- votes the member cast
      ('comeback_plans',        'user_id = $1'),
      ('support_plans',         'user_id = $1'),
      ('month_reviews',         'user_id = $1'),
      ('weekly_reviews',        'user_id = $1'),
      ('notification_settings', 'user_id = $1'),   -- NOTIF   -- G-WR
      ('prayer_locations',      'user_id = $1'),   -- SALAH-LOC
      ('notifications',         'user_id = $1'),
      ('whatsapp_contacts',     'user_id = $1'),
      ('buddy_family_members',  'user_id = $1'),
      ('buddy_pairs',           'member_a = $1 or member_b = $1'),
      ('family_posts',          'author_id = $1'),
      ('family_nudges',         'from_id = $1'),
      ('community_posts',       'author_id = $1'),
      ('community_replies',     'author_id = $1'),
      ('community_reactions',   'user_id = $1'),
      ('community_preferences', 'user_id = $1'),
      ('files',                 'owner_id = $1'),
      ('billing_customers',     'user_id = $1'),
      ('subscriptions',         'user_id = $1'),
      ('invoices',              'user_id = $1'),
      ('payments',              'user_id = $1'),
      ('refunds',               'payment_id in (select p.id from public.payments p where p.user_id = $1)'),
      ('membership_exits',      'user_id = $1'),
      ('money_entries',         'user_id = $1'),
      ('money_months',          'user_id = $1'),
      ('money_budget_items',    'user_id = $1'),
      ('money_goals',           'user_id = $1'),
      ('money_legacy_rows',     'user_id = $1'),
      ('journal_entries',       'user_id = $1'),
      ('learn_courses',         'user_id = $1'),
      ('learn_schedules',       'user_id = $1'),
      ('learn_lessons',         'user_id = $1'),
      ('learn_study_days',      'user_id = $1'),
      ('learn_breaks',          'user_id = $1'),
      ('learn_milestones',      'user_id = $1'),
      ('quran_profiles',        'user_id = $1'),
      ('quran_reading_days',    'user_id = $1'),
      ('quran_hifdh_logs',      'user_id = $1'),
      ('quran_revision_ayahs',  'user_id = $1'),
      ('quran_focus_sessions',  'user_id = $1'),
      ('quran_focus_notes',     'user_id = $1'),
      ('quran_readings',        'owner_id = $1'),
      ('quran_reading_marks',   'user_id = $1'),
      ('quran_circle_members',  'user_id = $1'),
      ('quran_attendance',      'user_id = $1'),
      ('quran_recitations',     'member_id = $1'),
      ('quran_peer_notes',      'sender_id = $1'),
      ('extension_requests',    'user_id = $1'),           -- D-20: asking for more time
      ('shop_redemptions',      'user_id = $1'),           -- G-05: the coin shop
      ('year_goals',            'user_id = $1'),           -- CARD-02: goals for the year
      ('coach_consents',        'user_id = $1'),           -- COACH: what they agreed to, and when
      ('coach_sessions',        'user_id = $1'),
      ('coach_turns',           'user_id = $1'),
      ('coach_reports',         'user_id = $1'),           -- COACH-REPORT
      ('problem_reports',       'user_id = $1')            -- Dec-58: Report a problem
    ) as t(tbl, own)
  loop
    continue when to_regclass('public.' || v_item.tbl) is null;   -- not built yet
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where %s', v_item.tbl, v_item.own)
      into v_rows using v_user;
    v_out := v_out || jsonb_build_object(v_item.tbl, v_rows);
  end loop;
  -- WHATSAPP-NUMBERS: a number moved from the old app.
  v_out := v_out || jsonb_build_object('moved_whatsapp', (
    select coalesce(jsonb_agg(jsonb_build_object('phone', w.phone, 'source', w.source, 'moved_at', w.moved_at)), '[]'::jsonb)
      from private.moved_whatsapp w where w.user_id = v_user));
  v_out := v_out || jsonb_build_object('day_prayers', (   -- PRAYERS-APART
    select coalesce(jsonb_agg(jsonb_build_object('space_id', x.space_id, 'day', x.day, 'due', x.due, 'done', x.done,
                                                 'left', x.left_prayers) order by x.day), '[]'::jsonb)
      from private.day_prayers x where x.user_id = v_user));
  v_out := v_out || jsonb_build_object('missed_day_undos', (
    select coalesce(jsonb_agg(jsonb_build_object('day', u.day, 'undone_at', u.undone_at) order by u.day), '[]'::jsonb)
      from public.missed_day_undos u where u.user_id = v_user));
  v_out := v_out || jsonb_build_object('payment_emails', (   -- PAYMENT-EMAIL
    select coalesce(jsonb_agg(jsonb_build_object('payment_id', e.payment_id, 'status', e.status, 'queued_at', e.queued_at,
                                                 'sent_at', e.sent_at) order by e.queued_at), '[]'::jsonb)
      from private.payment_emails e where e.user_id = v_user));
  return v_out;
end;
$function$;
