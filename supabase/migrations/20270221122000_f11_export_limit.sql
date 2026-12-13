-- F-11 (#264): a per-member limit on "Download my data", and one audit row per deletion request.
--
-- export_my_data reads every member table in one call. On a small database that is the heaviest thing
-- a member can do, and nothing stopped a member (or a script with their token) calling it again and
-- again. The limit is a rule in private.rate_limit_rules (20270221112000), so it can change with one
-- update: 5 downloads an hour per member. A refusal is SQLSTATE PT429, which PostgREST answers as
-- HTTP 429, and the Settings screen says to try again in an hour.
--
-- The function becomes volatile, because PostgREST runs a stable function in a read-only transaction
-- and counting a download is a write. The body is otherwise the same as
-- 20270221098000_export_problem_reports.sql: a later change to the export copies this version, with
-- the limit line. The pgTAP guard f11_export_limit fails if the limit or the volatility is dropped.

insert into private.rate_limit_rules (name, max_hits, period_seconds, note) values
  ('data_export_member', 5, 3600, 'Downloads of my data a member can run in an hour')
on conflict (name) do nothing;

create or replace function public.export_my_data()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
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
      ('pardon_requests',       'member_id = $1'),         -- pardons for the member's own days
      ('pardon_votes',          'reviewer_id = $1'),       -- votes the member cast
      ('comeback_plans',        'user_id = $1'),
      ('support_plans',         'user_id = $1'),
      ('month_reviews',         'user_id = $1'),
      ('notifications',         'user_id = $1'),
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
      ('quran_circle_members',  'user_id = $1'),
      ('quran_attendance',      'user_id = $1'),
      ('quran_recitations',     'member_id = $1'),
      ('quran_peer_notes',      'sender_id = $1'),
      ('extension_requests',    'user_id = $1'),           -- D-20: asking for more time
      ('problem_reports',       'user_id = $1')            -- Dec-58: Report a problem
    ) as t(tbl, own)
  loop
    continue when to_regclass('public.' || v_item.tbl) is null;   -- not built yet
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where %s', v_item.tbl, v_item.own)
      into v_rows using v_user;
    v_out := v_out || jsonb_build_object(v_item.tbl, v_rows);
  end loop;
  return v_out;
end;
$$;

revoke execute on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

-- Asking for deletion again changed nothing but added an audit row each time. Record it once.
create or replace function public.request_account_deletion()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  update public.profiles set deletion_requested_at = now() where id = v_user and deletion_requested_at is null;
  if found then
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (null, v_user, 'account.deletion_requested', 'profiles', v_user, '{}'::jsonb);
  end if;
end;
$$;
