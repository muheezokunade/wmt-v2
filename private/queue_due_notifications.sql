-- private.queue_due_notifications()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261214090000_notifications.sql
--   20261221090000_built_in_salah.sql
--   20270221141000_ap08_producers.sql
--   20270221560000_gwr_weekly_review.sql
--   20270221720000_notif_123.sql
--   20270222420000_goals_carry_on.sql
--   20270222450000_true_reminders.sql
--   20270222560000_goals_catch_up.sql
--   20270222890000_first_day.sql
--   20270222898000_first_prayers.sql
--   20270222899000_end_pause.sql
--   20270222940000_fee_deadline.sql

CREATE OR REPLACE FUNCTION private.queue_due_notifications()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_now timestamptz := private.rules_now();
  m record;
  v_tz text;
  v_local timestamp;
  v_day date;
  v_lock timestamptz;
  v_total integer;
  v_done integer;
  v_standard integer;
  v_item record;
  v_before integer;
  v_queued integer := 0;
  v_first text;
  v_need integer;
  v_paused text;
  v_paused_url text;
  v_started timestamptz := clock_timestamp();
  v_turn integer;
  v_failed integer := 0;
begin
  for m in
    select ms.space_id, ms.user_id from public.memberships ms join private.producer_page('recurring') page on page.source_id = ms.id
      join public.spaces sp on sp.id = ms.space_id and sp.status = 'active'
     where ms.status = 'active'
  loop
    v_turn := v_queued;
    begin                                                    -- ONE-TURN-EACH
    v_tz := private.member_time_zone(m.space_id, m.user_id);
    v_local := v_now at time zone v_tz;
    v_day := v_local::date;
    if v_now < private.lock_at(m.space_id, m.user_id, v_day - 1) then v_day := v_day - 1; end if;
    v_lock := private.lock_at(m.space_id, m.user_id, v_day);
    v_standard := coalesce((select daily_standard_pct from public.space_settings where space_id = m.space_id), 80);
    select count(*), count(*) filter (where d.done) into v_total, v_done
      from private.tasks_on(m.space_id, m.user_id, v_day) t
      left join public.task_days d on d.task_id = t.id and d.day = v_day;
    v_need := greatest(1, ceil(v_standard * v_total / 100.0)::int - v_done);

    select p.line, p.url into v_paused, v_paused_url from private.paused_line(m.space_id, m.user_id, v_now) p;   -- TRUE-REMINDERS
    if v_total > 0 and v_now < v_lock and not exists (select 1 from public.free_days where space_id = m.space_id and day = v_day)
       and not exists (select 1 from public.leave_days where space_id = m.space_id and user_id = m.user_id and day = v_day and status = 'booked')
       -- D-14 (reviewer, #27): a paused day (D-06) gets no reminders either.
       and not exists (select 1 from public.pauses where space_id = m.space_id and user_id = m.user_id and cancelled_at is null
                        and v_day between start_day and end_day) then
      -- Morning plan: 5:30 to 9am. Wording from the 03 Copy Deck (Notifications).
      if v_paused is not null then
        -- FEE-DEADLINE (A): "Ticking is paused" first and once, from 5:30am to 9pm; "still paused" only on later days.
        if private.paused_started_before_today(m.space_id, m.user_id, v_day) then
          if v_local::time >= time '05:30' and v_local::time < time '09:00' then
            perform private.queue_notification(m.space_id, m.user_id, 'morning', 'Ticking is still paused', left(v_paused, 200),
              v_paused_url, 'morning:' || v_day);
            v_queued := v_queued + 1;
          elsif v_local::time >= time '20:00' and v_local::time < time '21:00' then
            perform private.queue_notification(m.space_id, m.user_id, 'nudge', 'Ticking is still paused', left(v_paused, 200),
              v_paused_url, 'nudge:' || v_day);
            v_queued := v_queued + 1;
          end if;
        elsif v_local::time >= time '05:30' and v_local::time < time '21:00'
              and not exists (select 1 from public.notifications n where n.space_id = m.space_id and n.user_id = m.user_id
                                 and n.title = 'Ticking is paused'
                                 and n.created_at >= (select min(o.due_at) from private.overdue_items(m.space_id, m.user_id, v_now) o)) then
          -- Its own key: "Your day is ready" may already hold the morning key for today.
          perform private.queue_notification(m.space_id, m.user_id, 'morning', 'Ticking is paused', left(v_paused, 200),
            v_paused_url, 'paused:' || v_day);
          v_queued := v_queued + 1;
        end if;
      elsif v_local::time >= time '05:30' and v_local::time < time '09:00' then
        select t.title into v_first from private.tasks_on(m.space_id, m.user_id, v_day) t
         order by coalesce(t.at_time, case t.anchor when 'after_fajr' then time '05:40' when 'morning' then time '07:00'
                                         when 'after_zuhr' then time '13:15' when 'after_asr' then time '16:30'
                                         when 'after_maghrib' then time '18:45' when 'after_isha' then time '20:15'
                                         when 'evening' then time '21:00' else time '14:00' end), t.title
         limit 1;
        perform private.queue_notification(m.space_id, m.user_id, 'morning', 'Your day is ready',
          left(format('%s action%s today. First up: %s.', v_total, case when v_total = 1 then '' else 's' end, v_first), 200),
          '/today', 'morning:' || v_day);
        v_queued := v_queued + 1;
      end if;
      -- FIRST-PRAYERS: the morning the five prayers first count.
      if v_local::time >= time '05:30' and v_local::time < time '09:00'
         and private.is_first_prayer_day(m.space_id, m.user_id, v_day) then
        perform private.queue_notification(m.space_id, m.user_id, 'system', 'Your five daily prayers count from today',
          'Tick each one after you pray it.', '/today', 'prayers-first:' || v_day);
        v_queued := v_queued + 1;
      end if;
      -- FIRST-PRAYERS (Reviewer, c602): on the prayers' first day the evening notices count only their own actions,
      -- so neither is sent once those are enough, and "You need 4 more" never counts a prayer.
      if v_local::time >= time '20:00' and private.is_first_prayer_day(m.space_id, m.user_id, v_day) then
        select count(*) filter (where t.builtin is null), count(*) filter (where t.builtin is null and d.done) into v_total, v_done
          from private.tasks_on(m.space_id, m.user_id, v_day) t
          left join public.task_days d on d.task_id = t.id and d.day = v_day;
        v_need := greatest(1, ceil(v_standard * v_total / 100.0)::int - v_done);
      end if;
      -- 8pm nudge if under 50%: 8pm to 9pm.
      if v_paused is null and v_local::time >= time '20:00' and v_local::time < time '21:00' and v_done * 100 < 50 * v_total
         and private.counts_on(m.space_id, m.user_id, v_day) then   -- NEWCOMERS
        perform private.queue_notification(m.space_id, m.user_id, 'nudge', 'Still time today',
          format('%s action%s left. You need %s more for %s%%.', v_total - v_done, case when v_total - v_done = 1 then '' else 's' end,
                 v_need, v_standard), '/today', 'nudge:' || v_day);
        v_queued := v_queued + 1;
      end if;
      -- The lock warning: in the last hour, if under the standard. Urgent.
      if v_paused is null and v_now >= v_lock - interval '1 hour' and v_done * 100 < v_standard * v_total
         and private.counts_on(m.space_id, m.user_id, v_day) then   -- NEWCOMERS
        perform private.queue_notification(m.space_id, m.user_id, 'last_call', 'One hour to the lock',
          format('%s more and today counts.', v_need), '/today', 'lastcall:' || v_day, true);
        v_queued := v_queued + 1;
      end if;
    end if;

    -- NEWCOMERS: "Save and finish later" and never back.
    if v_local::time >= time '10:00' and v_local::time < time '11:00' then
      perform private.queue_notification(m.space_id, m.user_id, 'system', 'Finish setting up',
        'Your first day can''t start until you choose your goals and accept the rules.',
        '/welcome/' || coalesce((select o.step from public.onboarding o where o.space_id = m.space_id and o.user_id = m.user_id), 1),
        'setup:' || v_local::date)
        from private.rules_first r
       where r.space_id = m.space_id and r.user_id = m.user_id and r.first_day is null
         and v_local::date - r.since in (1, 4)
         and not exists (select 1 from public.onboarding o where o.space_id = m.space_id and o.user_id = m.user_id and o.from_old_app);
    end if;

    -- NEWCOMERS: the evening before the season's first day, once: their practice ends.
    if v_local::time >= time '19:00' and v_local::time < time '21:00' then
      perform private.queue_notification(m.space_id, m.user_id, 'system', 'Tomorrow counts',
        'Your first day is tomorrow, ' || to_char(v_local::date + 1, 'FMDay FMDD FMMonth') || '. It counts from Fajr.',
        '/today', 'firstday:' || (v_local::date + 1))
        from private.rules_first r
       where r.space_id = m.space_id and r.user_id = m.user_id and r.first_day is not null
         and r.counts_from = v_local::date + 1 and r.first_day <= r.counts_from
         and not exists (select 1 from public.onboarding o where o.space_id = m.space_id and o.user_id = m.user_id and o.from_old_app);
    end if;

    -- Missed-day deadlines (C5): urgent.
    if to_regclass('public.miss_items') is not null then
      for v_item in
        execute 'select i.id, i.kind::text as kind, i.due_at, p.first_name as member_name from public.miss_items i
                  join public.profiles p on p.id = i.member_id
                  where i.space_id = $1 and i.owner_id = $2 and i.status = ''open'' and i.due_at > $3' using m.space_id, m.user_id, v_now
      loop
        v_before := case when v_item.kind = 'donation' then 6 when v_item.due_at - v_now <= interval '1 hour' then 1 else 2 end;
        if v_item.due_at - v_now <= make_interval(hours => v_before) then
          perform private.queue_notification(m.space_id, m.user_id, 'deadline',
            left(case v_item.kind when 'donation' then 'Donation proof due soon'
                                  when 'buddy_note' then coalesce(v_item.member_name, 'Your buddy') || ' needs you'
                                  else 'Your reflection is due' end, 80),
            case v_item.kind
              when 'donation' then 'Upload the proof by ' || to_char(v_item.due_at at time zone v_tz, 'FMHH12am Dy') || case when v_paused is null then ', or ticking pauses.' else '.' end
              when 'buddy_note' then 'Send them a 2-minute voice note by ' || to_char(v_item.due_at at time zone v_tz, 'FMHH12am') || '.'
              else '5 minutes on yesterday. Due ' || to_char(v_item.due_at at time zone v_tz, 'FMHH12am') || '.' end,
            '/today/item/' || v_item.id, 'item:' || v_item.id || ':' || v_before || 'h', true);
          v_queued := v_queued + 1;
        end if;
      end loop;
    end if;
    -- G-WR: the weekly review reminder, Sunday at 8pm.
    v_queued := v_queued + private.queue_weekly_review_reminder(m.space_id, m.user_id, v_now);
    -- NOTIF-1 and NOTIF-3.
    v_queued := v_queued + private.queue_whatsapp_waiting(m.space_id, m.user_id, v_now) + private.queue_missed_morning(m.space_id, m.user_id, v_now);
    exception when others then
      v_queued := v_turn;
      v_failed := v_failed + 1;
      raise warning 'reminders_failed %', sqlstate;          -- no name or id: others read the logs
    end;
    -- GOALS-CARRY: from noon on a month's last day, or later for someone missed then.
    begin
      v_queued := v_queued + private.carry_month(m.space_id, m.user_id, v_now);
    exception when others then
      v_failed := v_failed + 1;
      raise warning 'goals_carry_failed %', sqlstate;
    end;
  end loop;
  perform public.record_job_run('wmt-queue-notifications', v_started, v_failed = 0, case when v_failed > 0 then 'BATCH_FAILED' end);
  return v_queued;
end;
$function$;
