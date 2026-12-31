-- public.missed_day_page(p_space uuid, p_day date, p_member uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222660000_why_missed.sql
--   20270222997500_prayers_apart.sql
--   20270222997590_admin_form.sql

CREATE OR REPLACE FUNCTION public.missed_day_page(p_space uuid, p_day date, p_member uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := private.current_user_id();
  v_user uuid := coalesce(p_member, v_me);
  v_own boolean := v_user = v_me;
  r public.day_results;
  v_was public.day_results;
  v_standard integer;
  v_lock timestamptz;
  v_tasks jsonb;
  v_rows integer;
  v_total integer;
  v_done integer;
  v_pct integer;
  v_must_left boolean;
  v_reason text;
  v_page jsonb;
  v_apart boolean;            -- PRAYERS-APART
  v_dp private.day_prayers;
begin
  -- Who is asking, before anything is read.
  if v_me is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if v_own then
    if not private.is_member(p_space) then return null; end if;
  elsif not private.has_role(p_space, '{owner,admin}')
     or not exists (select 1 from public.memberships m
                     where m.space_id = p_space and m.user_id = v_user and m.status in ('active', 'deactivated')) then
    return null;
  end if;

  select * into r from public.day_results d where d.space_id = p_space and d.user_id = v_user and d.day = p_day;
  -- A day pardoned or undone since was missed too: the member can still see it. An admin sees only days that are missed.
  if r.status is null or not (r.status = 'missed' or (v_own and r.status = 'pardoned')) then return null; end if;

  v_standard := coalesce((select s.daily_standard_pct from public.space_settings s where s.space_id = p_space), 80);
  -- When ticking closed for that day: the end of I slept off if it was used, else the lock the day had.
  v_lock := coalesce(
    (select max(u.open_until) from public.slept_off_uses u where u.space_id = p_space and u.user_id = v_user and u.day = p_day),
    least((select m.lock_at from private.day_lock_marks m where m.space_id = p_space and m.user_id = v_user and m.day = p_day),
          (select q.lock_due from private.day_close_queue q where q.space_id = p_space and q.user_id = v_user and q.day = p_day)),
    private.lock_at(p_space, v_user, p_day));

  -- The actions as they were that day, never from the ticks: an action set aside after it was ticked still has its tick.
  -- For an admin: excused days that began or ended after the close change what is set aside, so if the number of actions
  -- isn't what the close counted, none that excused days could have set aside are shown.
  -- PRAYERS-APART: on those days the prayers are counted apart, and only the member sees them here.
  v_apart := private.prayers_apart_on(p_space, p_day);
  select * into v_dp from private.day_prayers x where x.space_id = p_space and x.user_id = v_user and x.day = p_day;
  select count(*) into v_rows from private.tasks_on(p_space, v_user, p_day) k where k.builtin is null or not v_apart;
  with t as (
    select k.id, k.title, k.must, k.anchor, k.at_time, k.builtin, d.ticked_at, d.synced_at, coalesce(d.done, false) as done,
           -- Saved, but after ticking had closed and with no I slept off open.
           coalesce(d.done, false) and d.ticked_at >= v_lock as after_close,
           coalesce(v_apart and k.builtin is not null, false) as apart_prayer
      from private.tasks_on(p_space, v_user, p_day) k
      left join public.task_days d on d.task_id = k.id and d.day = p_day
     where (v_own or v_rows = r.tasks_total or not k.excused)
       and (v_own or not coalesce(v_apart and k.builtin is not null, false))   -- PRAYERS-APART: never to an admin
  ), c as (
    -- It didn't count only if the close counted fewer than are ticked.
    select t.*, t.after_close and case when t.apart_prayer then (select count(*) from t x where x.done and x.apart_prayer) > coalesce(v_dp.done, 0)
                                       else (select count(*) from t x where x.done and not x.apart_prayer) > r.tasks_done end as late from t
  )
  select count(*) filter (where not c.apart_prayer), count(*) filter (where c.done and not c.late and not c.apart_prayer),
         coalesce(bool_or(c.must and (c.late or not c.done) and not c.apart_prayer), false),
         coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'title', c.title,
           'must', c.must or (v_own and c.apart_prayer and (c.late or not c.done) and coalesce(v_dp.compulsory, false)),   -- PRAYERS-APART: for yesterday's app
           'anchor', c.anchor, 'at_time', to_char(c.at_time, 'HH24:MI'), 'builtin', c.builtin,
           'state', case when c.late then 'late' when c.done then 'done' else 'left' end,
           'ticked_at', case when c.done then c.ticked_at end,
           'saved_at', case when c.done and c.synced_at > c.ticked_at + interval '5 minutes' then c.synced_at end))
           order by c.ticked_at, c.title), '[]'::jsonb)
    into v_total, v_done, v_must_left, v_tasks
    from c;
  v_pct := case when v_total = 0 then 0 else floor(v_done * 100.0 / v_total) end;

  -- Why: as the close decided it, whatever has happened to the day since.
  v_was := r;
  v_was.status := 'missed';
  -- A day undone with the one that blocked it was missed only because something was overdue: counting it again lost that.
  v_was.blocked := v_was.blocked or exists (
    select 1 from public.missed_day_undos m where m.space_id = p_space and m.user_id = v_user and m.day = p_day and m.followed);
  v_reason := private.missed_reason(v_was);
  if v_own and v_reason is distinct from 'overdue' and v_dp.compulsory and cardinality(v_dp.left_prayers) > 0 then
    v_reason := 'prayer';   -- PRAYERS-APART: the member alone
  end if;
  -- An admin is never told of a reason the rows don't show.
  if not v_own and (v_total, v_done) is distinct from (r.tasks_total::integer, r.tasks_done::integer) and v_reason <> 'overdue'
     and not (v_reason = 'must' and v_must_left) then
    v_reason := case when v_pct < v_standard then 'under' end;
  end if;

  v_page := jsonb_build_object(
    'day', p_day, 'own', v_own, 'status', r.status, 'reason', v_reason, 'done', v_done, 'total', v_total, 'pct', v_pct,
    'standard_pct', v_standard, 'lock_at', v_lock, 'time_zone', private.member_time_zone(p_space, v_user), 'tasks', v_tasks,
    -- What was overdue when the day closed, by the rule that blocked it. That rule leaves out what was cleared, undone or
    -- pardoned since, so those are added here: they were still overdue then.
    'overdue', case when v_reason = 'overdue' then (
      select coalesce(jsonb_agg(jsonb_build_object('kind', case when s.id is not null then 'membership_fee' else o.kind::text end, 'day', o.day,
                                                   'to', case when o.kind = 'buddy_note' then p.first_name end) order by o.due_at, o.id), '[]'::jsonb)
        from (select id, kind, day, due_at, member_id from private.overdue_items(p_space, v_user, private.lock_at(p_space, v_user, p_day))
              union
              select i.id, i.kind, i.day, i.due_at, i.member_id
                from public.miss_items i, (select private.lock_at(p_space, v_user, p_day) as at) l
               where i.space_id = p_space and i.owner_id = v_user
                 and (i.voided_at > l.at or exists (select 1 from public.missed_day_undos m
                       where m.space_id = i.space_id and m.user_id = i.member_id and m.day = i.day and m.undone_at > l.at))
                 and coalesce((select q.due_before from private.deadlines_moved q where q.item_id = i.id and q.moved_at > l.at
                                order by q.moved_at limit 1), i.due_at) <= l.at
                 and coalesce(least(i.submitted_at, i.bailed_at, i.confirmed_at), 'infinity') > l.at
                 and not exists (select 1 from private.note_checks c where c.item_id = i.id and c.sent_at <= l.at and l.at < c.until_at)
                 -- Held then, while a pardon was decided or I slept off was open: it blocked nothing.
                 and not (i.member_id = i.owner_id and exists (select 1 from public.pardon_requests x
                       where x.space_id = i.space_id and x.member_id = i.member_id and x.day = i.day
                         and x.created_at <= l.at and coalesce(x.decided_at, 'infinity') > l.at))
                 and not exists (select 1 from public.slept_off_uses u where u.space_id = i.space_id and u.user_id = i.member_id
                       and u.day = i.day and u.used_at <= l.at and l.at <= u.open_until)) o
        left join public.subscriptions s on s.id = o.id
        left join public.profiles p on p.id = o.member_id) else '[]'::jsonb end);

  if v_own then
    -- Only ever in the member's own answer: what was set aside and why, excused days, and what they still owe.
    return v_page || jsonb_build_object(
      'prayers', case when v_dp.day is not null then jsonb_build_object('due', v_dp.due, 'done', v_dp.done,
                   'left', to_jsonb(v_dp.left_prayers), 'compulsory', v_dp.compulsory) end,   -- PRAYERS-APART
      'undone', exists (select 1 from public.missed_day_undos m where m.space_id = p_space and m.user_id = v_user and m.day = p_day),
      'excused', private.is_excused(v_user, p_day),
      'set_aside', (select coalesce(jsonb_agg(jsonb_build_object('title', a ->> 'title', 'why', a ->> 'why')), '[]'::jsonb)
                      from jsonb_array_elements(private.set_aside_on(p_space, v_user, p_day)) a),
      'owed', (select jsonb_build_object('id', i.id, 'kind', i.kind) from public.miss_items i
                where i.space_id = p_space and i.owner_id = v_user and i.member_id = v_user and i.day = p_day and i.status = 'open'
                order by i.kind <> 'reflection_note' limit 1));
  end if;

  -- PRAYERS-APART: a day missed for a compulsory item (an own MUST or a prayer), one form, with no %, counts or list.
  if private.compulsory_left(r) then
    v_page := (v_page - 'pct' - 'done' - 'total' - 'tasks') || jsonb_build_object('reason', 'compulsory');
  end if;

  -- An admin looked at a member's day: who, whose and which day. Never which actions.
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_me, 'missed_day.opened', 'day_results', v_user, jsonb_build_object('day', p_day));
  return v_page || jsonb_build_object('first_name', (select p.first_name from public.profiles p where p.id = v_user));
end $function$;
