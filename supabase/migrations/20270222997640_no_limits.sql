-- NO-LIMITS (Muheez, 30 Dec): no small limit on what a person writes. Every such column keeps one high safety ceiling,
-- 20,000 characters, the length the old app's moved posts already had. A course's link or provider goes to 2,000.
-- Names, titles, units, places, codes, amounts, notifications and the coach's 1,000 stay as they were, and so do the
-- minimums (20 letters for a pause or a change, 10 for deactivating and undoing).
-- Nothing is cut silently any more: the functions that kept the first 200, 500 or 1,000 letters now keep them all, and
-- past the ceiling the save is refused, so the app can say so with the words still in the box.
-- Every check here is wider than the one it replaces, so no saved row can break it.
-- Functions are changed in place, each piece checked to be there once. Undo: scripts/oneoff/2027-01-no-limits-undo.sql.

-- All the tables together, before anything else (docs/engineering/busy-tables.md).
do $$
declare
  v_before text := current_setting('lock_timeout');
  v_until timestamptz := clock_timestamp() + interval '60 seconds';
begin
  loop
    begin
      perform set_config('lock_timeout', '2s', true);
      lock table public.goals in access exclusive mode;
      lock table public.miss_items in access exclusive mode nowait;
      lock table public.journal_entries in access exclusive mode nowait;
      lock table public.family_posts in access exclusive mode nowait;
      lock table public.community_posts in access exclusive mode nowait;
      lock table public.community_replies in access exclusive mode nowait;
      lock table public.community_reports in access exclusive mode nowait;
      lock table public.family_reports in access exclusive mode nowait;
      lock table public.month_reviews in access exclusive mode nowait;
      lock table public.weekly_reviews in access exclusive mode nowait;
      lock table public.action_requests in access exclusive mode nowait;
      lock table public.pause_requests in access exclusive mode nowait;
      lock table public.extension_requests in access exclusive mode nowait;
      lock table public.member_deactivations in access exclusive mode nowait;
      lock table private.fee_free in access exclusive mode nowait;
      lock table public.membership_exits in access exclusive mode nowait;
      lock table public.problem_reports in access exclusive mode nowait;
      lock table public.money_entries in access exclusive mode nowait;
      lock table public.money_months in access exclusive mode nowait;
      lock table public.money_goals in access exclusive mode nowait;
      lock table public.quran_focus_notes in access exclusive mode nowait;
      lock table public.quran_peer_notes in access exclusive mode nowait;
      lock table public.quran_recitations in access exclusive mode nowait;
      lock table public.shop_rewards in access exclusive mode nowait;
      lock table public.shop_redemptions in access exclusive mode nowait;
      lock table public.store_products in access exclusive mode nowait;
      lock table public.events in access exclusive mode nowait;
      lock table public.learn_courses in access exclusive mode nowait;
      exit;
    exception when lock_not_available then
      if clock_timestamp() > v_until then raise exception 'NO-LIMITS: the tables stayed in use too long; run this again'; end if;
      perform pg_sleep(0.1);
    end;
  end loop;
  perform set_config('lock_timeout', v_before, true);
end $$;

alter table public.goals
  drop constraint goals_why_check, add constraint goals_why_check check (char_length(why) <= 20000);
alter table public.miss_items
  drop constraint miss_items_note_check, add constraint miss_items_note_check check (char_length(note) <= 20000);
alter table public.journal_entries
  drop constraint journal_entries_gratitude_check, add constraint journal_entries_gratitude_check check (char_length(gratitude) <= 20000),
  drop constraint journal_entries_reflection_check, add constraint journal_entries_reflection_check check (char_length(reflection) <= 20000);
alter table public.family_posts
  drop constraint family_posts_body_check, add constraint family_posts_body_check check (char_length(body) <= 20000 and (char_length(btrim(body)) >= 1 or voice_file_id is not null));
alter table public.community_posts
  drop constraint community_posts_body_check, add constraint community_posts_body_check check (char_length(btrim(body)) between 2 and 20000 or (moved_from_old and char_length(btrim(body)) between 1 and 20000));
alter table public.community_replies
  drop constraint community_replies_body_check, add constraint community_replies_body_check check (char_length(btrim(body)) between 2 and 20000);
alter table public.community_reports
  drop constraint community_reports_reason_check, add constraint community_reports_reason_check check (char_length(btrim(reason)) between 2 and 20000);
alter table public.family_reports
  drop constraint family_reports_reason_check, add constraint family_reports_reason_check check (char_length(btrim(reason)) between 2 and 20000);
alter table public.month_reviews
  drop constraint month_reviews_worked_check, add constraint month_reviews_worked_check check (char_length(worked) <= 20000),
  drop constraint month_reviews_fell_short_check, add constraint month_reviews_fell_short_check check (char_length(fell_short) <= 20000),
  drop constraint month_reviews_change_check, add constraint month_reviews_change_check check (char_length(change) <= 20000);
alter table public.weekly_reviews
  drop constraint weekly_reviews_reflection_check, add constraint weekly_reviews_reflection_check check (char_length(reflection) <= 20000);
alter table public.action_requests
  drop constraint action_requests_reason_check, add constraint action_requests_reason_check check (char_length(btrim(reason)) between 20 and 20000),
  drop constraint action_requests_note_check, add constraint action_requests_note_check check (note is null or char_length(note) <= 20000);
alter table public.pause_requests
  drop constraint pause_requests_reason_check, add constraint pause_requests_reason_check check (char_length(btrim(reason)) between 20 and 20000),
  drop constraint pause_requests_note_check, add constraint pause_requests_note_check check (note is null or char_length(note) <= 20000),
  drop constraint pause_requests_end_reason_check, add constraint pause_requests_end_reason_check check (end_reason is null or char_length(end_reason) <= 20000);
alter table public.extension_requests
  drop constraint extension_requests_reason_check, add constraint extension_requests_reason_check check (char_length(btrim(reason)) between 3 and 20000),
  drop constraint extension_requests_note_check, add constraint extension_requests_note_check check (char_length(note) <= 20000);
alter table public.member_deactivations
  drop constraint member_deactivations_reason_check, add constraint member_deactivations_reason_check check (char_length(btrim(reason)) between 10 and 20000);
alter table private.fee_free
  drop constraint fee_free_reason_check, add constraint fee_free_reason_check check (length(btrim(reason)) between 3 and 20000);
alter table public.membership_exits
  drop constraint membership_exits_settlement_note_check, add constraint membership_exits_settlement_note_check check (char_length(settlement_note) <= 20000);
alter table public.problem_reports
  drop constraint problem_reports_message_check, add constraint problem_reports_message_check check (char_length(btrim(message)) between 3 and 20000);
alter table public.money_entries
  drop constraint money_entries_note_check, add constraint money_entries_note_check check (char_length(note) <= 20000);
alter table public.money_months
  drop constraint money_months_note_check, add constraint money_months_note_check check (char_length(note) <= 20000);
alter table public.money_goals
  drop constraint money_goals_note_check, add constraint money_goals_note_check check (char_length(note) <= 20000);
alter table public.quran_focus_notes
  drop constraint quran_focus_notes_body_check, add constraint quran_focus_notes_body_check check (char_length(btrim(body)) between 1 and 20000);
alter table public.quran_peer_notes
  drop constraint quran_peer_notes_body_check, add constraint quran_peer_notes_body_check check (char_length(btrim(body)) between 1 and 20000);
alter table public.quran_recitations
  drop constraint quran_recitations_feedback_check, add constraint quran_recitations_feedback_check check (char_length(feedback) <= 20000);
alter table public.shop_rewards
  drop constraint shop_rewards_description_check, add constraint shop_rewards_description_check check (char_length(description) <= 20000);
alter table public.shop_redemptions
  drop constraint shop_redemptions_note_check, add constraint shop_redemptions_note_check check (char_length(note) <= 20000);
alter table public.store_products
  drop constraint store_products_description_check, add constraint store_products_description_check check (char_length(description) <= 20000);
alter table public.events
  drop constraint events_description_check, add constraint events_description_check check (char_length(description) <= 20000);
alter table public.learn_courses
  drop constraint learn_courses_provider_check, add constraint learn_courses_provider_check check (char_length(provider) <= 2000);

-- A notice holds 200 letters. When it quotes an admin's note, a longer one ends with "…" instead of stopping mid-word unsaid.
create function private.notice_cut(p_words text, p_most integer)
returns text language sql immutable set search_path = '' as $$
  select case when char_length(p_words) > p_most then rtrim(left(p_words, p_most - 1)) || '…' else p_words end
$$;
revoke all on function private.notice_cut(text, integer) from public, anon, authenticated;

do $$
declare
  x record;
  v_def text;
begin
  for x in select * from (values
    ('public.request_extension(text,uuid,text)', 'if char_length(btrim(p_reason)) > 500 then raise exception ''reason_too_long''', 'if char_length(btrim(p_reason)) > 20000 then raise exception ''reason_too_long'''),
    ('public.decide_extension(uuid,boolean,date,text)', 'if char_length(v_note) > 500 then raise exception ''note_too_long''', 'if char_length(v_note) > 20000 then raise exception ''note_too_long'''),
    ('public.request_pause(uuid,date,date,boolean,uuid[],text,uuid)', 'if char_length(btrim(p_reason)) > 1000 then raise exception ''reason_too_long''', 'if char_length(btrim(p_reason)) > 20000 then raise exception ''reason_too_long'''),
    ('public.admin_create_pause(uuid,uuid,date,date,boolean,uuid[],text)', 'if char_length(btrim(p_reason)) > 1000 then raise exception ''reason_too_long''', 'if char_length(btrim(p_reason)) > 20000 then raise exception ''reason_too_long'''),
    ('public.admin_end_pause(uuid,boolean,text)', 'if char_length(btrim(p_reason)) > 500 then raise exception ''reason_too_long''', 'if char_length(btrim(p_reason)) > 20000 then raise exception ''reason_too_long'''),
    ('public.request_action_change(uuid,text,jsonb,text,uuid)', 'if char_length(btrim(p_reason)) > 1000 then raise exception ''reason_too_long''', 'if char_length(btrim(p_reason)) > 20000 then raise exception ''reason_too_long'''),
    ('public.undo_missed_day(uuid,uuid,date,text)', 'if char_length(v_reason) > 500 then raise exception ''reason_too_long''', 'if char_length(v_reason) > 20000 then raise exception ''reason_too_long'''),
    ('public.deactivate_member(uuid,uuid,text)', 'if char_length(v_reason) > 500 then raise exception ''reason_too_long''', 'if char_length(v_reason) > 20000 then raise exception ''reason_too_long'''),
    ('public.decide_redemption(uuid,text,text)', 'if char_length(v_note) > 300 then raise exception ''note_too_long''', 'if char_length(v_note) > 20000 then raise exception ''note_too_long'''),
    ('public.admin_settle_membership_exit(uuid,uuid,text,text)', 'length(v_note) not between 3 and 300', 'length(v_note) not between 3 and 20000'),
    ('public.reserve_admin_refund(uuid,uuid,uuid,text)', 'length(btrim(p_reason)) not between 3 and 300', 'length(btrim(p_reason)) not between 3 and 20000'),
    ('private.platform_space(uuid,text)', 'char_length(btrim(coalesce(p_reason, ''''))) not between 3 and 300', 'char_length(btrim(coalesce(p_reason, ''''))) not between 3 and 20000'),
    ('public.post_family_message(uuid,text,uuid)', 'left(btrim(p_body), 1000)', 'btrim(p_body)'),
    ('public.post_family_voice(uuid,uuid,text)', 'left(btrim(coalesce(p_body, '''')), 1000)', 'btrim(coalesce(p_body, ''''))'),
    ('public.report_problem(uuid,text,text,text)', 'left(btrim(p_message), 1000)', 'btrim(p_message)'),
    ('public.save_month_review(uuid,date,text,text,text)', 'left(btrim(p_worked), 1000)', 'btrim(p_worked)'),
    ('public.save_month_review(uuid,date,text,text,text)', 'left(btrim(p_fell_short), 1000)', 'btrim(p_fell_short)'),
    ('public.save_month_review(uuid,date,text,text,text)', 'left(btrim(p_change), 1000)', 'btrim(p_change)'),
    ('public.save_weekly_review(uuid,date,jsonb,text)', 'left(btrim(p_reflection), 500)', 'btrim(p_reflection)'),
    ('public.set_fee_free(uuid,uuid,boolean,text)', 'left(btrim(p_reason), 200)', 'btrim(p_reason)'),
    ('public.decide_extension(uuid,boolean,date,text)', 'left(''Your '' || private.extension_label(r.kind) || '' is now due ''', 'private.notice_cut(''Your '' || private.extension_label(r.kind) || '' is now due '''),
    ('public.decide_extension(uuid,boolean,date,text)', 'left(case when r.kind = ''renewal'' then', 'private.notice_cut(case when r.kind = ''renewal'' then'),
    ('public.decide_redemption(uuid,text,text)', 'left(v_row.reward_name || ''.''', 'private.notice_cut(v_row.reward_name || ''.'''),
    ('public.decide_redemption(uuid,text,text)', 'left(''Your '' || v_row.coins || '' coins are back. ''', 'private.notice_cut(''Your '' || v_row.coins || '' coins are back. ''')
  ) as p(f, was, becomes) loop
    v_def := pg_get_functiondef(x.f::regprocedure);
    if (length(v_def) - length(replace(v_def, x.was, ''))) / length(x.was) <> 1 then
      raise exception 'NO-LIMITS: % has changed; update this migration', x.f;
    end if;
    execute replace(v_def, x.was, x.becomes);
  end loop;
end $$;
