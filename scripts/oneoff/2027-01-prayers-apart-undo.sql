-- PRAYERS-APART undo (20270222997500, with Claude 4's rules version 20270222997550 that reads its date), by itself. Staging first; on production only with Muheez.
-- Revert src/lib/history.ts and src/lib/adminMissed.ts FIRST, before this runs: they call my_day_results and admin_day_pcts,
-- which this drops. Welcome from #988 needs nothing: it sends p_shown to accept_covenant, and on the one-argument function
-- this brings back it gets PGRST202 and calls again with p_space alone, so "I commit" works either way.
-- Undo 20270222997900 first if it was applied.
-- Each patched function goes back to its body before the update: every patch is reversed from the live body, and refuses
-- if the body has changed since. Then the new functions, the trigger, the table and the two settings go.
-- What stays: days closed under the rule keep the status they were given (nothing is recounted). A day can be closed again
-- with private.close_member_day(space, member, day) after the undo, which uses the old rule. private.day_prayers is
-- dropped with its rows: those numbers were kept only for the members' own screens.
-- private.prayers_apart_told (who had the morning notice) goes too.
begin;

create function pg_temp.pa_unpatch(p_fn regprocedure, p_new text, p_old text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_new, ''))) / greatest(length(p_new), 1);
begin
  if v_n <> 1 then
    raise exception 'PRAYERS-APART undo: % has changed (found % times): %', p_fn, v_n, left(p_new, 80);
  end if;
  execute replace(v_def, p_new, p_old);
end;
$$;



select pg_temp.pa_unpatch('public.export_my_data()',
$n$  v_out := v_out || jsonb_build_object('day_prayers', (   -- PRAYERS-APART
    select coalesce(jsonb_agg(jsonb_build_object('space_id', x.space_id, 'day', x.day, 'due', x.due, 'done', x.done,
                                                 'left', x.left_prayers) order by x.day), '[]'::jsonb)
      from private.day_prayers x where x.user_id = v_user));
  v_out := v_out || jsonb_build_object('missed_day_undos', ($n$,
$o$  v_out := v_out || jsonb_build_object('missed_day_undos', ($o$);

select pg_temp.pa_unpatch('public.set_salah_must(uuid, text, boolean)',
$n$  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if (select s.prayers_apart_from from public.space_settings s where s.space_id = p_space) is not null then
    raise exception 'prayers_apart' using errcode = 'P0001';   -- PRAYERS-APART: every prayer is compulsory
  end if;$n$,
$o$  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;$o$);

select pg_temp.pa_unpatch('public.set_task_done(uuid, date, boolean, uuid, timestamp with time zone, timestamp with time zone)',
$n$  select count(*), count(*) filter (where d.done) into v_total, v_done
    from private.tasks_on(v_task.space_id, v_user, p_day) t
    left join public.task_days d on d.task_id = t.id and d.day = p_day
   where t.builtin is null or not private.prayers_apart_on(v_task.space_id, p_day);   -- PRAYERS-APART
  -- SYNC-LATER part B$n$,
$o$  select count(*), count(*) filter (where d.done) into v_total, v_done
    from private.tasks_on(v_task.space_id, v_user, p_day) t
    left join public.task_days d on d.task_id = t.id and d.day = p_day;
  -- SYNC-LATER part B$o$);

select pg_temp.pa_unpatch('private.queue_due_notifications()',
$n$      elsif v_local::time >= time '05:30' and v_local::time < time '09:00' and not v_merge then   -- PRAYERS-APART: else it's in that notice
        select t.title into v_first$n$,
$o$      elsif v_local::time >= time '05:30' and v_local::time < time '09:00' then
        select t.title into v_first$o$);

select pg_temp.pa_unpatch('private.queue_due_notifications()',
$n$      -- PRAYERS-APART (Reviewer, c702): 'start' on the start date, 'back' on the first morning back (90 days, not told yet),
      -- only for members whose first day is before the start date. Merged with the plan, except on excused days or while
      -- ticking is paused, when both stay as they are.
      v_pa_kind := null; v_merge := false;
      if v_local::time >= time '05:30' and v_local::time < time '09:00' and private.prayers_apart_on(m.space_id, v_day) then
        if private.prayers_apart_before(m.space_id, m.user_id, v_tz) then
          if (select s.prayers_apart_from from public.space_settings s where s.space_id = m.space_id) = v_day then
            v_pa_kind := 'start';
          elsif v_day <= (select s.prayers_apart_from from public.space_settings s where s.space_id = m.space_id) + 90
                and not exists (select 1 from private.prayers_apart_told t where t.space_id = m.space_id and t.user_id = m.user_id) then
            v_pa_kind := 'back';
          end if;
        end if;
        v_merge := v_paused is null and not private.is_excused(m.user_id, v_day)
                   and (v_pa_kind is not null or private.is_first_prayer_day(m.space_id, m.user_id, v_day));
        if v_merge then
          select t.title into v_first from private.tasks_on(m.space_id, m.user_id, v_day) t
           order by coalesce(t.at_time, case t.anchor when 'after_fajr' then time '05:40' when 'morning' then time '07:00'
                                           when 'after_zuhr' then time '13:15' when 'after_asr' then time '16:30'
                                           when 'after_maghrib' then time '18:45' when 'after_isha' then time '20:15'
                                           when 'evening' then time '21:00' else time '14:00' end), t.title
           limit 1;
          -- Reviewer, c707: a notice holds 200 characters and a title 120, so the title is shortened with "…" to leave room
          -- for the longest opening ("Tick all five. Your 80% is your own actions only. ", 51), and the sentence still ends.
          v_plan := format('%s today. First up: ', private.morning_count_words(m.space_id, m.user_id, v_day, v_total));
          v_first := case when length(v_first) > 200 - 51 - length(v_plan) - 1
                          then left(v_first, 200 - 51 - length(v_plan) - 2) || '…' else v_first end;
          v_plan := v_plan || v_first || '.';
          select count(*) filter (where t.builtin is null or t.builtin not in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha')) into v_own
            from private.tasks_on(m.space_id, m.user_id, v_day) t;
        end if;
      end if;
      -- Morning plan: 5:30 to 9am. Wording from the 03 Copy Deck (Notifications).
      if v_paused is not null then$n$,
$o$      -- Morning plan: 5:30 to 9am. Wording from the 03 Copy Deck (Notifications).
      if v_paused is not null then$o$);

select pg_temp.pa_unpatch('private.queue_due_notifications()',
$n$         and private.is_first_prayer_day(m.space_id, m.user_id, v_day)
         and v_pa_kind is null then   -- PRAYERS-APART: the start date's own notice says it
        perform private.queue_notification(m.space_id, m.user_id, 'system',
          case when private.prayers_apart_on(m.space_id, v_day) then 'Your five daily prayers start today'   -- PRAYERS-APART
               else 'Your five daily prayers count from today' end,
          case when v_merge then 'Tick each one after you pray it. ' || v_plan else 'Tick each one after you pray it.' end,$n$,
$o$         and private.is_first_prayer_day(m.space_id, m.user_id, v_day) then
        perform private.queue_notification(m.space_id, m.user_id, 'system', 'Your five daily prayers count from today',
          'Tick each one after you pray it.',$o$);

select pg_temp.pa_unpatch('private.queue_due_notifications()',
$n$          left(format('%s today. First up: %s.', private.morning_count_words(m.space_id, m.user_id, v_day, v_total), v_first), 200),   -- PRAYERS-APART$n$,
$o$          left(format('%s action%s today. First up: %s.', v_total, case when v_total = 1 then '' else 's' end, v_first), 200),$o$);

select pg_temp.pa_unpatch('private.queue_due_notifications()',
$n$      if v_paused is null and v_now >= v_lock - interval '1 hour'
         and (v_done * 100 < v_standard * v_total or cardinality(v_pleft) > 0)   -- PRAYERS-APART
         and private.counts_on(m.space_id, m.user_id, v_day) then   -- NEWCOMERS
        perform private.queue_notification(m.space_id, m.user_id, 'last_call', 'One hour to the lock',
          private.last_call_words(v_pleft, v_done * 100 < v_standard * v_total, v_need, v_day), '/today', 'lastcall:' || v_day, true);$n$,
$o$      if v_paused is null and v_now >= v_lock - interval '1 hour' and v_done * 100 < v_standard * v_total
         and private.counts_on(m.space_id, m.user_id, v_day) then   -- NEWCOMERS
        perform private.queue_notification(m.space_id, m.user_id, 'last_call', 'One hour to the lock',
          format('%s more and today counts.', v_need), '/today', 'lastcall:' || v_day, true);$o$);

select pg_temp.pa_unpatch('private.queue_due_notifications()',
$n$      -- PRAYERS-APART: from the start date the nudge and the last call count own actions only, and the last call names
      -- the due prayers still unticked (none on excused days or on the prayers' first day).
      -- Worked out only inside the 8pm and last-hour windows (Reviewer, c672: this runs for everyone every few minutes).
      v_pleft := '{}';
      if ((v_local::time >= time '20:00' and v_local::time < time '21:00') or v_now >= v_lock - interval '1 hour')
         and private.prayers_apart_on(m.space_id, v_day) then
        select c.own_total, c.own_done, case when c.compulsory then c.prayers_left else '{}'::text[] end
          into v_total, v_done, v_pleft
          from private.prayers_apart_counts(m.space_id, m.user_id, v_day) c;
        v_need := greatest(1, ceil(v_standard * v_total / 100.0)::int - v_done);
      end if;
      -- PRAYERS-APART (Claude 4's words, #988): the morning of the start date, 5:30 to 9am, once; and (Reviewer, c695) a
      -- member from before it who wasn't told that morning (paused, on leave, a free day), once, on the first morning back,
      -- for 90 days. Reviewer, c702: only members whose first day is before the start date, and the notice carries the
      -- morning plan (no "Your day is ready") and is urgent, except on excused days or while ticking is paused.
      if v_pa_kind is not null then
        perform private.queue_notification(m.space_id, m.user_id, 'system',
          case v_pa_kind when 'start' then 'Your five prayers stand on their own from today' else 'Your five prayers stand on their own now' end,
          case when v_merge then 'Tick all five. ' || case when v_own > 0 then 'Your 80% is your own actions only. ' else '' end || v_plan
               else 'Tick all five. Your 80% is your own actions only.' end,
          '/today', 'prayers-apart-day:' || v_day, v_merge);
        insert into private.prayers_apart_told (space_id, user_id, told_on) values (m.space_id, m.user_id, v_day) on conflict do nothing;
        v_queued := v_queued + 1;
      end if;
      -- 8pm nudge if under 50%: 8pm to 9pm.$n$,
$o$      -- 8pm nudge if under 50%: 8pm to 9pm.$o$);

select pg_temp.pa_unpatch('private.queue_due_notifications()',
$n$  v_failed integer := 0;
  v_pleft text[] := '{}';   -- PRAYERS-APART
  v_pa_kind text;           -- PRAYERS-APART: 'start' or 'back', who is told the prayers stand apart this morning
  v_merge boolean := false; -- PRAYERS-APART: that notice, or a new member's "start today", carries the morning plan
  v_plan text;
  v_own integer;$n$,
$o$  v_failed integer := 0;$o$);

select pg_temp.pa_unpatch('public.slept_off_day(uuid, date)',
$n$    'tasks', v_tasks,
    'prayers', private.prayers_apart_block(p_space, v_user, p_day));   -- PRAYERS-APART$n$,
$o$    'tasks', v_tasks);$o$);

select pg_temp.pa_unpatch('public.missed_day_page(uuid, date, uuid)',
$n$           'title', c.title,
           'must', c.must or (v_own and c.apart_prayer and (c.late or not c.done) and coalesce(v_dp.compulsory, false)),   -- PRAYERS-APART: for yesterday's app
           'anchor', c.anchor,$n$,
$o$           'title', c.title, 'must', c.must, 'anchor', c.anchor,$o$);

select pg_temp.pa_unpatch('public.missed_day_page(uuid, date, uuid)',
$n$    return v_page || jsonb_build_object(
      'prayers', case when v_dp.day is not null then jsonb_build_object('due', v_dp.due, 'done', v_dp.done,
                   'left', to_jsonb(v_dp.left_prayers), 'compulsory', v_dp.compulsory) end,   -- PRAYERS-APART
      'undone',$n$,
$o$    return v_page || jsonb_build_object(
      'undone',$o$);

select pg_temp.pa_unpatch('public.missed_day_page(uuid, date, uuid)',
$n$  v_reason := private.missed_reason(v_was);
  if v_own and v_reason is distinct from 'overdue' and v_dp.compulsory and cardinality(v_dp.left_prayers) > 0 then
    v_reason := 'prayer';   -- PRAYERS-APART: the member alone
  end if;$n$,
$o$  v_reason := private.missed_reason(v_was);$o$);

select pg_temp.pa_unpatch('public.missed_day_page(uuid, date, uuid)',
$n$  select count(*) filter (where not c.apart_prayer), count(*) filter (where c.done and not c.late and not c.apart_prayer),
         coalesce(bool_or(c.must and (c.late or not c.done) and not c.apart_prayer), false),$n$,
$o$  select count(*), count(*) filter (where c.done and not c.late),
         coalesce(bool_or(c.must and (c.late or not c.done)), false),$o$);

select pg_temp.pa_unpatch('public.missed_day_page(uuid, date, uuid)',
$n$    select t.*, t.after_close and case when t.apart_prayer then (select count(*) from t x where x.done and x.apart_prayer) > coalesce(v_dp.done, 0)
                                       else (select count(*) from t x where x.done and not x.apart_prayer) > r.tasks_done end as late from t$n$,
$o$    select t.*, t.after_close and (select count(*) from t x where x.done) > r.tasks_done as late from t$o$);

select pg_temp.pa_unpatch('public.missed_day_page(uuid, date, uuid)',
$n$           coalesce(d.done, false) and d.ticked_at >= v_lock as after_close,
           coalesce(v_apart and k.builtin is not null, false) as apart_prayer
      from private.tasks_on(p_space, v_user, p_day) k
      left join public.task_days d on d.task_id = k.id and d.day = p_day
     where (v_own or v_rows = r.tasks_total or not k.excused)
       and (v_own or not coalesce(v_apart and k.builtin is not null, false))   -- PRAYERS-APART: never to an admin$n$,
$o$           coalesce(d.done, false) and d.ticked_at >= v_lock as after_close
      from private.tasks_on(p_space, v_user, p_day) k
      left join public.task_days d on d.task_id = k.id and d.day = p_day
     where v_own or v_rows = r.tasks_total or not k.excused$o$);

select pg_temp.pa_unpatch('public.missed_day_page(uuid, date, uuid)',
$n$  -- PRAYERS-APART: on those days the prayers are counted apart, and only the member sees them here.
  v_apart := private.prayers_apart_on(p_space, p_day);
  select * into v_dp from private.day_prayers x where x.space_id = p_space and x.user_id = v_user and x.day = p_day;
  select count(*) into v_rows from private.tasks_on(p_space, v_user, p_day) k where k.builtin is null or not v_apart;$n$,
$o$  select count(*) into v_rows from private.tasks_on(p_space, v_user, p_day);$o$);

select pg_temp.pa_unpatch('public.missed_day_page(uuid, date, uuid)',
$n$  v_page jsonb;
  v_apart boolean;            -- PRAYERS-APART
  v_dp private.day_prayers;
begin$n$,
$o$  v_page jsonb;
begin$o$);

select pg_temp.pa_unpatch('private.family_must_left(uuid, uuid)',
$n$    from private.tasks_on(p_space, p_user, v_day) t
    left join public.task_days d on d.task_id = t.id and d.day = v_day
   where t.builtin is null or not private.prayers_apart_on(p_space, v_day);   -- PRAYERS-APART$n$,
$o$    from private.tasks_on(p_space, p_user, v_day) t
    left join public.task_days d on d.task_id = t.id and d.day = v_day;$o$);

select pg_temp.pa_unpatch('private.buddy_card(uuid, uuid, boolean)',
$n$      from private.tasks_on(p_space, v_buddy, v_day) t
      left join public.task_days d on d.task_id = t.id and d.day = v_day
     where t.builtin is null or not private.prayers_apart_on(p_space, v_day);   -- PRAYERS-APART$n$,
$o$      from private.tasks_on(p_space, v_buddy, v_day) t
      left join public.task_days d on d.task_id = t.id and d.day = v_day;$o$);

select pg_temp.pa_unpatch('public.family_space(uuid)',
$n$                            left join public.task_days d on d.task_id = t.id and d.day = private.member_date(p_space, fm.user_id)
                           where t.builtin is null or not private.prayers_apart_on(p_space, private.member_date(p_space, fm.user_id))) end,   -- PRAYERS-APART$n$,
$o$                            left join public.task_days d on d.task_id = t.id and d.day = private.member_date(p_space, fm.user_id)) end,$o$);

select pg_temp.pa_unpatch('public.my_day(uuid)',
$n$                                 from private.tasks_on(p_space, fm.user_id, v_day) t
                                 left join public.task_days d on d.task_id = t.id and d.day = v_day
                                where t.builtin is null or not private.prayers_apart_on(p_space, v_day))   -- PRAYERS-APART$n$,
$o$                                 from private.tasks_on(p_space, fm.user_id, v_day) t
                                 left join public.task_days d on d.task_id = t.id and d.day = v_day)$o$);

select pg_temp.pa_unpatch('public.my_day(uuid)',
$n$    'prayers_first', private.is_first_prayer_day(p_space, v_user, v_day),   -- FIRST-PRAYERS
    'prayers', v_prayers,   -- PRAYERS-APART$n$,
$o$    'prayers_first', private.is_first_prayer_day(p_space, v_user, v_day),   -- FIRST-PRAYERS$o$);

select pg_temp.pa_unpatch('public.my_day(uuid)',
$n$           'must', t.must or (t.builtin is not null and coalesce((v_prayers ->> 'compulsory')::boolean, false)),   -- PRAYERS-APART
           'goal_id', t.goal_id, 'pillar', coalesce(g.pillar, 'faith'), 'builtin', t.builtin,$n$,
$o$           'must', t.must, 'goal_id', t.goal_id, 'pillar', coalesce(g.pillar, 'faith'), 'builtin', t.builtin,$o$);

select pg_temp.pa_unpatch('public.my_day(uuid)',
$n$  v_next := (date_trunc('month', v_day) + interval '1 month')::date;
  v_prayers := private.prayers_apart_block(p_space, v_user, v_day);   -- PRAYERS-APART
$n$,
$o$  v_next := (date_trunc('month', v_day) + interval '1 month')::date;
$o$);

select pg_temp.pa_unpatch('public.my_day(uuid)',
$n$  v_family jsonb;
  v_prayers jsonb;   -- PRAYERS-APART
begin$n$,
$o$  v_family jsonb;
begin$o$);

select pg_temp.pa_unpatch('public.my_day(uuid)',
$n$    'result', (select jsonb_build_object('status', r.status, 'pct', r.pct, 'reason', private.my_missed_reason(r)) from public.day_results r$n$,
$o$    'result', (select jsonb_build_object('status', r.status, 'pct', r.pct, 'reason', private.missed_reason(r)) from public.day_results r$o$);

select pg_temp.pa_unpatch('private.missed_reason(public.day_results)',
$n$    when r.must_missed and (coalesce((select s.non_negotiable_miss_is_missed_day from public.space_settings s
                                       where s.space_id = r.space_id), true)
                            or r.pct >= coalesce((select s.daily_standard_pct from public.space_settings s
                                                   where s.space_id = r.space_id), 80)) then 'must'   -- PRAYERS-APART$n$,
$o$    when r.must_missed and coalesce((select s.non_negotiable_miss_is_missed_day from public.space_settings s
                                      where s.space_id = r.space_id), true) then 'must'$o$);

select pg_temp.pa_unpatch('private.close_member_day(uuid, uuid, date)',
$n$  -- PRAYERS-APART: the prayers' numbers, for the member alone.
  if v_apart then
    insert into private.day_prayers (space_id, user_id, day, due, done, left_prayers, compulsory)
    values (p_space, p_user, p_day, pa.due, pa.prayers_done, pa.prayers_left, pa.compulsory)
    on conflict (space_id, user_id, day) do update
      set due = excluded.due, done = excluded.done, left_prayers = excluded.left_prayers,
          compulsory = excluded.compulsory, closed_at = now();
  else
    delete from private.day_prayers where space_id = p_space and user_id = p_user and day = p_day;
  end if;

  -- Coins and XP for the day (+1 / +3 coins; XP from reward_rules; never both).$n$,
$o$  -- Coins and XP for the day (+1 / +3 coins; XP from reward_rules; never both).$o$);

select pg_temp.pa_unpatch('private.close_member_day(uuid, uuid, date)',
$n$  -- PRAYERS-APART: from the start date the five prayers stand apart (private.prayers_apart_judge).
  v_apart := private.prayers_apart_on(p_space, p_day) and v_status not in ('free', 'paused', 'leave')
             and private.counts_on(p_space, p_user, p_day);
  if v_apart then
    select * into pa from private.prayers_apart_judge(p_space, p_user, p_day, v_blocked);
    v_status := pa.status::public.day_status;
    v_total := pa.total;
    v_done := pa.done;
    v_pct := pa.pct;
    v_must_missed := pa.must_missed;
  end if;

  -- FIRST-PRAYERS: on the first day the prayers count, unticked prayers can't make the day a missed one.
  if not v_apart and v_status in ('missed', 'met') and not v_blocked$n$,
$o$  -- FIRST-PRAYERS: on the first day the prayers count, unticked prayers can't make the day a missed one.
  if v_status in ('missed', 'met') and not v_blocked$o$);

select pg_temp.pa_unpatch('private.close_member_day(uuid, uuid, date)',
$n$  v_blocked boolean := false;
  v_apart boolean := false;   -- PRAYERS-APART
  pa record;
begin$n$,
$o$  v_blocked boolean := false;
begin$o$);

drop function public.admin_day_pcts(uuid, uuid[], date[]);
drop function public.my_day_results(uuid);
drop function private.compulsory_left(public.day_results);
-- The rules version (20270222997550, Claude 4, in this same release) reads prayers_apart_from, so it goes first: the two
-- functions it replaced get their bodies from before it, and its helper goes. Refuses if any has changed since.
do $$ begin
  if md5(pg_get_functiondef('public.accept_covenant(uuid,text)'::regprocedure)) <> '494aac6ea83fe9f671443184febec39f'
     or md5(pg_get_functiondef('public.complete_onboarding(uuid)'::regprocedure)) <> '0a81618826cd0956cf8dab41f32cf6c2'
     or md5(pg_get_functiondef('private.covenant_version(uuid,uuid)'::regprocedure)) <> '52e8d188a5f15f913f6a73a1ec7d25f4' then
    raise exception 'PRAYERS-APART undo: the rules version''s functions have changed since 20270222997550; nothing was undone';
  end if;
end $$;
-- SHOWN: the two-argument version goes, and the one-argument version from before comes back with its grants.
drop function public.accept_covenant(uuid, text);
CREATE FUNCTION public.accept_covenant(p_space uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_at timestamptz;
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  insert into public.covenant_acceptances (space_id, user_id, version)
  values (p_space, v_user, private.covenant_version())
  on conflict (space_id, user_id, version) do update set version = excluded.version
  returning accepted_at into v_at;
  return v_at;
end;
$function$;
revoke execute on function public.accept_covenant(uuid) from public, anon;
grant execute on function public.accept_covenant(uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.complete_onboarding(p_space uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  p public.profiles;
  v_at timestamptz;
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into p from public.profiles where id = v_user;
  if coalesce(btrim(p.first_name), '') = '' then raise exception 'name_needed' using errcode = 'P0001'; end if;
  if p.gender is null then raise exception 'gender_needed' using errcode = 'P0001'; end if;
  if p.adult_confirmed_at is null then raise exception 'adult_needed' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.covenant_acceptances
                  where space_id = p_space and user_id = v_user and version = private.covenant_version()) then
    raise exception 'covenant_needed' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.memberships where space_id = p_space and user_id = v_user and status = 'active' and family_visibility_at is not null) then raise exception 'consent_needed' using errcode = 'P0001'; end if;
  insert into public.onboarding as o (space_id, user_id, step, completed_at)
  values (p_space, v_user, 6, now())
  on conflict (space_id, user_id) do update set step = 6, completed_at = coalesce(o.completed_at, now())
  returning completed_at into v_at;
  return v_at;
end;
$function$;
drop function private.covenant_version(uuid, uuid);

drop function private.last_call_words(text[], boolean, integer, date);
drop function private.morning_count_words(uuid, uuid, date, integer);
drop function private.prayers_apart_before(uuid, uuid, text);
drop function private.prayer_name(text, date);
drop function private.my_missed_reason(public.day_results);
drop function private.prayers_apart_block(uuid, uuid, date);
drop function private.prayers_apart_judge(uuid, uuid, date, boolean);
drop function private.prayers_apart_counts(uuid, uuid, date);
drop function private.prayers_apart_on(uuid, date);
drop table private.day_prayers;
drop table private.prayers_apart_told;
drop trigger space_settings_prayers_apart_date on public.space_settings;
drop function private.prayers_apart_date_guard();
alter table public.space_settings drop column prayers_apart_from, drop column prayers_compulsory;

commit;
