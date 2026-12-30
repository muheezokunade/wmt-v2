-- NO-LIMITS undo (20270222997640), by itself. Staging first; on production only with Muheez.
-- Nothing anyone wrote is cut or deleted. The functions go back to their old limits. Each column's old limit comes back only
-- when every saved row fits it. Where someone has already written more, that column keeps 20,000: the old limit, even as NOT
-- VALID, is checked again whenever the row changes, so a long pause request could no longer be answered, nor a long post hidden.
-- The app's own boxes hold people to the old limits again once the app itself is put back; put the app back first.
-- To put the update back: take the line 20270222997640 out of supabase_migrations.schema_migrations, then apply it again.
-- Prints table and column names with counts only. A second run stops and changes nothing.
begin;
do $$ begin
  if to_regprocedure('private.notice_cut(text,integer)') is null then
    raise exception 'NO-LIMITS undo: the update isn''t there; nothing was changed';
  end if;
end $$;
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
      if clock_timestamp() > v_until then raise exception 'NO-LIMITS undo: the tables stayed in use too long; run this again'; end if;
      perform pg_sleep(0.1);
    end;
  end loop;
  perform set_config('lock_timeout', v_before, true);
end $$;

do $$
declare
  x record;
  v_def text;
begin
  for x in select * from (values
    ('public.decide_redemption(uuid,text,text)', 'private.notice_cut(''Your '' || v_row.coins || '' coins are back. ''', 'left(''Your '' || v_row.coins || '' coins are back. '''),
    ('public.decide_redemption(uuid,text,text)', 'private.notice_cut(v_row.reward_name || ''.''', 'left(v_row.reward_name || ''.'''),
    ('public.decide_extension(uuid,boolean,date,text)', 'private.notice_cut(case when r.kind = ''renewal'' then', 'left(case when r.kind = ''renewal'' then'),
    ('public.decide_extension(uuid,boolean,date,text)', 'private.notice_cut(''Your '' || private.extension_label(r.kind) || '' is now due ''', 'left(''Your '' || private.extension_label(r.kind) || '' is now due '''),
    ('public.set_fee_free(uuid,uuid,boolean,text)', 'btrim(p_reason)', 'left(btrim(p_reason), 200)'),
    ('public.save_weekly_review(uuid,date,jsonb,text)', 'btrim(p_reflection)', 'left(btrim(p_reflection), 500)'),
    ('public.save_month_review(uuid,date,text,text,text)', 'btrim(p_change)', 'left(btrim(p_change), 1000)'),
    ('public.save_month_review(uuid,date,text,text,text)', 'btrim(p_fell_short)', 'left(btrim(p_fell_short), 1000)'),
    ('public.save_month_review(uuid,date,text,text,text)', 'btrim(p_worked)', 'left(btrim(p_worked), 1000)'),
    ('public.report_problem(uuid,text,text,text)', 'btrim(p_message)', 'left(btrim(p_message), 1000)'),
    ('public.post_family_voice(uuid,uuid,text)', 'btrim(coalesce(p_body, ''''))', 'left(btrim(coalesce(p_body, '''')), 1000)'),
    ('public.post_family_message(uuid,text,uuid)', 'btrim(p_body)', 'left(btrim(p_body), 1000)'),
    ('private.platform_space(uuid,text)', 'char_length(btrim(coalesce(p_reason, ''''))) not between 3 and 20000', 'char_length(btrim(coalesce(p_reason, ''''))) not between 3 and 300'),
    ('public.reserve_admin_refund(uuid,uuid,uuid,text)', 'length(btrim(p_reason)) not between 3 and 20000', 'length(btrim(p_reason)) not between 3 and 300'),
    ('public.admin_settle_membership_exit(uuid,uuid,text,text)', 'length(v_note) not between 3 and 20000', 'length(v_note) not between 3 and 300'),
    ('public.decide_redemption(uuid,text,text)', 'if char_length(v_note) > 20000 then raise exception ''note_too_long''', 'if char_length(v_note) > 300 then raise exception ''note_too_long'''),
    ('public.deactivate_member(uuid,uuid,text)', 'if char_length(v_reason) > 20000 then raise exception ''reason_too_long''', 'if char_length(v_reason) > 500 then raise exception ''reason_too_long'''),
    ('public.undo_missed_day(uuid,uuid,date,text)', 'if char_length(v_reason) > 20000 then raise exception ''reason_too_long''', 'if char_length(v_reason) > 500 then raise exception ''reason_too_long'''),
    ('public.request_action_change(uuid,text,jsonb,text,uuid)', 'if char_length(btrim(p_reason)) > 20000 then raise exception ''reason_too_long''', 'if char_length(btrim(p_reason)) > 1000 then raise exception ''reason_too_long'''),
    ('public.admin_end_pause(uuid,boolean,text)', 'if char_length(btrim(p_reason)) > 20000 then raise exception ''reason_too_long''', 'if char_length(btrim(p_reason)) > 500 then raise exception ''reason_too_long'''),
    ('public.admin_create_pause(uuid,uuid,date,date,boolean,uuid[],text)', 'if char_length(btrim(p_reason)) > 20000 then raise exception ''reason_too_long''', 'if char_length(btrim(p_reason)) > 1000 then raise exception ''reason_too_long'''),
    ('public.request_pause(uuid,date,date,boolean,uuid[],text,uuid)', 'if char_length(btrim(p_reason)) > 20000 then raise exception ''reason_too_long''', 'if char_length(btrim(p_reason)) > 1000 then raise exception ''reason_too_long'''),
    ('public.decide_extension(uuid,boolean,date,text)', 'if char_length(v_note) > 20000 then raise exception ''note_too_long''', 'if char_length(v_note) > 500 then raise exception ''note_too_long'''),
    ('public.request_extension(text,uuid,text)', 'if char_length(btrim(p_reason)) > 20000 then raise exception ''reason_too_long''', 'if char_length(btrim(p_reason)) > 500 then raise exception ''reason_too_long''')
  ) as p(f, was, becomes) loop
    v_def := pg_get_functiondef(x.f::regprocedure);
    if (length(v_def) - length(replace(v_def, x.was, ''))) / length(x.was) <> 1 then
      raise exception 'NO-LIMITS undo: % has changed; nothing was undone', x.f;
    end if;
    execute replace(v_def, x.was, x.becomes);
  end loop;
end $$;

drop function private.notice_cut(text, integer);

do $$
declare
  x record;
  v_long bigint;
begin
  for x in select * from (values
    ('public.goals', 'goals_why_check', 'why', 500, 'char_length(why) <= 500'),
    ('public.miss_items', 'miss_items_note_check', 'note', 500, 'char_length(note) <= 500'),
    ('public.journal_entries', 'journal_entries_gratitude_check', 'gratitude', 200, 'char_length(gratitude) <= 200'),
    ('public.journal_entries', 'journal_entries_reflection_check', 'reflection', 2000, 'char_length(reflection) <= 2000'),
    ('public.family_posts', 'family_posts_body_check', 'body', 1000, 'char_length(body) <= 1000 and (char_length(btrim(body)) >= 1 or voice_file_id is not null)'),
    ('public.community_posts', 'community_posts_body_check', 'body', 2000, 'char_length(btrim(body)) between 2 and 2000 or (moved_from_old and char_length(btrim(body)) between 1 and 20000)'),
    ('public.community_replies', 'community_replies_body_check', 'body', 1000, 'char_length(btrim(body)) between 2 and 1000'),
    ('public.community_reports', 'community_reports_reason_check', 'reason', 500, 'char_length(btrim(reason)) between 2 and 500'),
    ('public.family_reports', 'family_reports_reason_check', 'reason', 500, 'char_length(btrim(reason)) between 2 and 500'),
    ('public.month_reviews', 'month_reviews_worked_check', 'worked', 1000, 'char_length(worked) <= 1000'),
    ('public.month_reviews', 'month_reviews_fell_short_check', 'fell_short', 1000, 'char_length(fell_short) <= 1000'),
    ('public.month_reviews', 'month_reviews_change_check', 'change', 1000, 'char_length(change) <= 1000'),
    ('public.weekly_reviews', 'weekly_reviews_reflection_check', 'reflection', 500, 'char_length(reflection) <= 500'),
    ('public.action_requests', 'action_requests_reason_check', 'reason', 1000, 'char_length(btrim(reason)) between 20 and 1000'),
    ('public.action_requests', 'action_requests_note_check', 'note', 500, 'note is null or char_length(note) <= 500'),
    ('public.pause_requests', 'pause_requests_reason_check', 'reason', 1000, 'char_length(btrim(reason)) between 20 and 1000'),
    ('public.pause_requests', 'pause_requests_note_check', 'note', 500, 'note is null or char_length(note) <= 500'),
    ('public.pause_requests', 'pause_requests_end_reason_check', 'end_reason', 500, 'end_reason is null or char_length(end_reason) <= 500'),
    ('public.extension_requests', 'extension_requests_reason_check', 'reason', 500, 'char_length(btrim(reason)) between 3 and 500'),
    ('public.extension_requests', 'extension_requests_note_check', 'note', 500, 'char_length(note) <= 500'),
    ('public.member_deactivations', 'member_deactivations_reason_check', 'reason', 500, 'char_length(btrim(reason)) between 10 and 500'),
    ('private.fee_free', 'fee_free_reason_check', 'reason', 200, 'length(btrim(reason)) between 3 and 200'),
    ('public.membership_exits', 'membership_exits_settlement_note_check', 'settlement_note', 300, 'char_length(settlement_note) <= 300'),
    ('public.problem_reports', 'problem_reports_message_check', 'message', 1000, 'char_length(btrim(message)) between 3 and 1000'),
    ('public.money_entries', 'money_entries_note_check', 'note', 2000, 'char_length(note) <= 2000'),
    ('public.money_months', 'money_months_note_check', 'note', 2000, 'char_length(note) <= 2000'),
    ('public.money_goals', 'money_goals_note_check', 'note', 2000, 'char_length(note) <= 2000'),
    ('public.quran_focus_notes', 'quran_focus_notes_body_check', 'body', 2000, 'char_length(btrim(body)) between 1 and 2000'),
    ('public.quran_peer_notes', 'quran_peer_notes_body_check', 'body', 500, 'char_length(btrim(body)) between 1 and 500'),
    ('public.quran_recitations', 'quran_recitations_feedback_check', 'feedback', 500, 'char_length(feedback) <= 500'),
    ('public.shop_rewards', 'shop_rewards_description_check', 'description', 400, 'char_length(description) <= 400'),
    ('public.shop_redemptions', 'shop_redemptions_note_check', 'note', 300, 'char_length(note) <= 300'),
    ('public.store_products', 'store_products_description_check', 'description', 2000, 'char_length(description) <= 2000'),
    ('public.events', 'events_description_check', 'description', 4000, 'char_length(description) <= 4000'),
    ('public.learn_courses', 'learn_courses_provider_check', 'provider', 120, 'char_length(provider) <= 120')
  ) as c(tab, con, col, was, rule) loop
    execute format('select count(*) from %s where not (%s)', x.tab, x.rule) into v_long;
    if v_long > 0 then
      raise notice '% %: % saved row(s) are longer than %, so it keeps the high ceiling', x.tab, x.col, v_long, x.was;
    else
      execute format('alter table %s drop constraint %I, add constraint %I check (%s)', x.tab, x.con, x.con, x.rule);
    end if;
  end loop;
end $$;
commit;
notify pgrst, 'reload schema';
