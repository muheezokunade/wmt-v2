-- CALM-PAUSED (Reviewer, #830 28 Dec 01:33, after FEES-JANUARY): fewer notices that say the same thing. Built switched off:
-- nothing changes until the platform flag calm_paused is on, and Muheez sees the words first. Number 998500 (Reviewer, 01:50).
--
-- While ticking is paused, "Ticking is still paused" came at 5:35am and again at 8:05pm with the same words, every day
-- (26 in 13 days in FEES-JANUARY). With calm_paused on:
--   * 5:35am, from the second blocked day: as now.
--   * 8:05pm: only when everything overdue is something they can do that evening (an open voice note or donation proof, or the
--     fee), so doing it before 11pm lets them tick today; and only on the first five blocked days. Its words say what to do.
--     Nothing is sent when they're only waiting on someone (something sent and still being checked).
--   * After five blocked days: the morning one only.
--   * A voice note due at 9am (their reflection, or their buddy's): one reminder an hour before, not one at two hours and one at
--     one with the same words. A donation proof keeps its six hours' notice.
--   * "Your voice note for … is overdue. Send it to tick again." (was "Record it"): notes are sent on WhatsApp now.
-- Undo: scripts/oneoff/2027-01-calm-paused-undo.sql.

select private.allow_feature_flag('calm_paused', 'CALM-PAUSED: fewer repeated notices while ticking is paused; on after Muheez sees the words');

-- The days in a row before p_day that closed as blocked (a blocked day is one ticking was paused at the lock).
create function private.blocked_days_before(p_space uuid, p_user uuid, p_day date)
returns integer
language sql
stable security definer
set search_path = ''
as $$
  select count(*)::int from (
    select r.day, r.blocked, row_number() over (order by r.day desc) as k
      from public.day_results r
     where r.space_id = p_space and r.user_id = p_user and r.day < p_day and r.day >= p_day - 30) x
   where x.blocked and x.day = p_day - x.k::int
$$;
revoke all on function private.blocked_days_before(uuid, uuid, date) from public, anon, authenticated;

-- The evening's words when everything overdue can be done now; null when any of it is only waiting. The hour is the group's
-- own close ("before 11pm" for WMT), as private.deadline_words writes it. Missed-day notes are sent on WhatsApp and marked as
-- sent, not recorded in the app (RECORD_MISS_NOTES = false), so a voice note is "sent" (Reviewer, #830 28 Dec 07:57).
create function private.paused_evening_line(p_space uuid, p_user uuid, p_at timestamptz)
returns text
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  i public.miss_items;
  v_n integer;
  v_tz text;
  v_close timestamptz;
  v_by text;
begin
  v_n := (select count(*) from private.overdue_items(p_space, p_user, p_at));
  -- Waiting: something sent and being checked that still blocks (a note sent on WhatsApp before TICKS-WHILE-CHECKED began).
  -- The fee's row is 'open'.
  if v_n = 0 or exists (select 1 from private.overdue_items(p_space, p_user, p_at) o where o.status <> 'open') then
    return null;
  end if;
  v_tz := private.member_time_zone(p_space, p_user);
  v_close := private.lock_at(p_space, p_user, (p_at at time zone v_tz)::date);
  v_by := 'before ' || lower(to_char(v_close at time zone v_tz,
            case when extract(minute from v_close at time zone v_tz) = 0 then 'FMHH12am' else 'FMHH12:MIam' end));
  if v_n > 1 then
    return format('Clear the %s things that are overdue %s, and you can tick today.', v_n, v_by);
  end if;
  select * into i from private.overdue_items(p_space, p_user, p_at) limit 1;
  if i.note = 'membership fee' and i.kind = 'donation' and exists (select 1 from public.subscriptions s where s.id = i.id) then
    return (select 'Pay ' || private.money_text(p.amount_kobo, p.currency) || ' on your Membership page ' || v_by || ', and you can tick today.'
              from public.subscriptions s join public.member_plans p on p.id = s.plan_id where s.id = i.id);
  end if;
  return case i.kind
           when 'donation' then format('Upload your donation proof for %s %s, and you can tick today.', to_char(i.day, 'Dy FMDD Mon'), v_by)
           when 'buddy_note' then format('Send your voice note to %s %s, and you can tick today.',
             coalesce((select nullif(btrim(first_name), '') from public.profiles where id = i.member_id), 'your buddy'), v_by)
           else format('Send your voice note for %s %s, and you can tick today.', to_char(i.day, 'Dy FMDD Mon'), v_by) end;
end;
$$;
revoke all on function private.paused_evening_line(uuid, uuid, timestamptz) from public, anon, authenticated;

-- Each piece must be found exactly once, so this still applies after other changes to the function (#987's 997500 changes
-- it in other places), and the undo takes back only these pieces.
create function pg_temp.calm_patch(p_fn regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
begin
  if v_n <> 1 then
    raise exception 'CALM-PAUSED: % has changed (found % times): %', p_fn, v_n, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- The 8pm notice while ticking is paused.
select pg_temp.calm_patch('private.queue_due_notifications()',
E'          elsif v_local::time >= time \'20:00\' and v_local::time < time \'21:00\' then\n            perform private.queue_notification(m.space_id, m.user_id, \'nudge\', \'Ticking is still paused\', left(v_paused, 200),\n              v_paused_url, \'nudge:\' || v_day);\n            v_queued := v_queued + 1;\n          end if;',
E'          elsif v_local::time >= time \'20:00\' and v_local::time < time \'21:00\' then\n            -- CALM-PAUSED (998500, off until the calm_paused flag is on): 8pm only when they can still clear it that evening,\n            -- and only on the first five blocked days; with words that say what to do before 11pm.\n            if not public.feature_enabled(\'calm_paused\', m.space_id) then\n              perform private.queue_notification(m.space_id, m.user_id, \'nudge\', \'Ticking is still paused\', left(v_paused, 200),\n                v_paused_url, \'nudge:\' || v_day);\n              v_queued := v_queued + 1;\n            elsif private.paused_evening_line(m.space_id, m.user_id, v_now) is not null\n                  and private.blocked_days_before(m.space_id, m.user_id, v_day) < 5 then\n              perform private.queue_notification(m.space_id, m.user_id, \'nudge\', \'There’s still time today\',\n                left(private.paused_evening_line(m.space_id, m.user_id, v_now), 200), v_paused_url, \'nudge:\' || v_day);\n              v_queued := v_queued + 1;\n            end if;\n          end if;');

-- One reminder for a voice note.
select pg_temp.calm_patch('private.queue_due_notifications()',
E'        if v_item.due_at - v_now <= make_interval(hours => v_before) then',
E'        if v_item.due_at - v_now <= make_interval(hours => v_before)\n           -- CALM-PAUSED: one reminder for a voice note (an hour before), not two with the same words.\n           and not (v_before = 2 and v_item.kind <> \'donation\' and public.feature_enabled(\'calm_paused\', m.space_id)) then');

-- The overdue line (morning notice and Today): "Send it", behind the same switch.
select pg_temp.calm_patch('private.paused_line(uuid, uuid, timestamp with time zone)',
E'            else format(\'Your voice note for %s is overdue. Record it to tick again.\', v_day) end',
E'            -- CALM-PAUSED: notes are sent on WhatsApp, not recorded in the app (Reviewer, #830 28 Dec 07:57).\n            else format(\'Your voice note for %s is overdue. %s it to tick again.\', v_day,\n                        case when public.feature_enabled(\'calm_paused\', p_space) then \'Send\' else \'Record\' end) end');

drop function pg_temp.calm_patch(regprocedure, text, text);
