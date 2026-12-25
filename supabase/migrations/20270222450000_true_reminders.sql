-- TRUE-REMINDERS (#27, Claude 9's ten-day walk, 23 Dec). Things a phone said that weren't so, or weren't said at all.
-- 1. While something overdue pauses ticking, the reminders still said "Your day is ready" and "7 more and today counts".
--    Now the morning and the 8pm ones say what is overdue instead, and there's no "One hour to the lock".
-- 2. The end of the free days: the first notice came at 11:10pm. Now it's at 9am the next morning, day 8, the day they can
--    first pay (DEC-20). After the free days ended nothing more was said until ticking stopped five days later: now there's
--    one in the morning of the last day to pay, with the time, and with what happens to that day if they don't. No rule
--    about money changes.

-- "Your voice note for Sat 2 Jan is overdue. Record it to tick again. 3 more things are overdue too.", from the oldest; null when nothing is.
create function private.paused_line(p_space uuid, p_user uuid, p_at timestamptz, out line text, out url text)
language plpgsql stable security definer set search_path = '' as $$
declare
  i public.miss_items;
  v_n integer := (select count(*) from private.overdue_items(p_space, p_user, p_at));
  v_day text;
begin
  if v_n = 0 then return; end if;
  -- Something to do comes before something to wait for, as on Today.
  select * into i from private.overdue_items(p_space, p_user, p_at) o order by o.status <> 'open', o.due_at, o.id limit 1;
  v_day := to_char(i.day, 'Dy FMDD Mon');
  if i.note = 'membership fee' and i.kind = 'donation' and exists (select 1 from public.subscriptions s where s.id = i.id) then
    line := (select 'Pay ' || private.money_text(p.amount_kobo, p.currency) || ' on your Membership page to tick again.'
               from public.subscriptions s join public.member_plans p on p.id = s.plan_id where s.id = i.id);
    url := '/you/membership';
    return;
  end if;
  url := '/today/item/' || i.id;
  -- A WhatsApp note waiting for an admin. If Muheez decides it no longer pauses ticking, private.overdue_items stops returning
  -- it and these two lines are never reached: nothing else here says it.
  if i.status <> 'open' then
    line := 'An admin is checking your voice note. You can tick again once they confirm it.';
    return;
  end if;
  line := case i.kind
            when 'donation' then format('Your donation proof for %s is overdue. Upload it to tick again.', v_day)
            when 'buddy_note' then format('Your voice note to %s for %s is overdue. Send it to tick again.',
              coalesce((select nullif(btrim(first_name), '') from public.profiles where id = i.member_id), 'your buddy'), v_day)
            else format('Your voice note for %s is overdue. Record it to tick again.', v_day) end
          || case when v_n = 2 then ' 1 more thing is overdue too.' when v_n > 2 then format(' %s more things are overdue too.', v_n - 1) else '' end;
end $$;
revoke all on function private.paused_line(uuid, uuid, timestamptz) from public, anon, authenticated;

-- Every migration of one update runs in the same session, so a helper another left behind would clash.
drop function if exists pg_temp.patch(regprocedure, text, text);
drop function if exists pg_temp.patch(regprocedure, text, text, integer);
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'TEN-DAYS: % has changed; update this migration', p_fn;
  end if;
  execute replace(def, p_old, p_new);
end $$;

select pg_temp.patch('private.queue_due_notifications()'::regprocedure,
$o$  v_need integer;
begin$o$, $n$  v_need integer;
  v_paused text;
  v_paused_url text;
begin$n$);
select pg_temp.patch('private.queue_due_notifications()'::regprocedure,
$o$    if v_total > 0 and v_now < v_lock and not exists$o$,
$n$    select p.line, p.url into v_paused, v_paused_url from private.paused_line(m.space_id, m.user_id, v_now) p;   -- TRUE-REMINDERS
    if v_total > 0 and v_now < v_lock and not exists$n$);
select pg_temp.patch('private.queue_due_notifications()'::regprocedure,
$o$      if v_local::time >= time '05:30' and v_local::time < time '09:00' then
        select t.title$o$,
$n$      if v_paused is not null then
        if v_local::time >= time '05:30' and v_local::time < time '09:00' then
          perform private.queue_notification(m.space_id, m.user_id, 'morning', 'Ticking is paused', left(v_paused, 200),
            v_paused_url, 'morning:' || v_day);
          v_queued := v_queued + 1;
        elsif v_local::time >= time '20:00' and v_local::time < time '21:00' then
          perform private.queue_notification(m.space_id, m.user_id, 'nudge', 'Ticking is still paused', left(v_paused, 200),
            v_paused_url, 'nudge:' || v_day);
          v_queued := v_queued + 1;
        end if;
      elsif v_local::time >= time '05:30' and v_local::time < time '09:00' then
        select t.title$n$);
select pg_temp.patch('private.queue_due_notifications()'::regprocedure,
$o$      if v_local::time >= time '20:00' and v_local::time < time '21:00' and v_done * 100 < 50 * v_total then$o$,
$n$      if v_paused is null and v_local::time >= time '20:00' and v_local::time < time '21:00' and v_done * 100 < 50 * v_total then$n$);
select pg_temp.patch('private.queue_due_notifications()'::regprocedure,
$o$      if v_now >= v_lock - interval '1 hour' and v_done * 100 < v_standard * v_total then$o$,
$n$      if v_paused is null and v_now >= v_lock - interval '1 hour' and v_done * 100 < v_standard * v_total then$n$);
select pg_temp.patch('private.queue_due_notifications()'::regprocedure,
$o$to_char(v_item.due_at at time zone v_tz, 'FMHH12am Dy') || ', or ticking pauses.'$o$,
$n$to_char(v_item.due_at at time zone v_tz, 'FMHH12am Dy') || case when v_paused is null then ', or ticking pauses.' else '.' end$n$);

-- The free days ending: 9am on day 8 (on their own clock), instead of the night before at the hour of the lock.
select pg_temp.patch('private.trial_payments()'::regprocedure,
$o$     where x.status = 'trialing' and x.trial_ends_at is not null and x.trial_ends_at - interval '3 days' <= v_now$o$,
$n$     where x.status = 'trialing' and x.trial_ends_at is not null
       and (x.trial_ends_at <= v_now
            or v_now >= (((x.trial_ends_at at time zone private.member_time_zone(x.space_id, x.user_id))::date - 2) + time '09:00')
                          at time zone private.member_time_zone(x.space_id, x.user_id))$n$);
select pg_temp.patch('private.trial_payments()'::regprocedure,
$o$        'Pay ' || v_fee || ' from Membership within 5 days to keep ticking.', '/you/membership'$o$,
$n$        'Pay ' || v_fee || ' on your Membership page by '
          || lower(to_char((s.trial_ends_at + interval '5 days') at time zone s.tz, 'FMHH12am'))
          || to_char((s.trial_ends_at + interval '5 days') at time zone s.tz, ' FMDay FMDD FMMonth') || ' to keep ticking.', '/you/membership'$n$);
select pg_temp.patch('private.trial_payments()'::regprocedure,
$o$  return v_count;
$o$,
$n$  -- TRUE-REMINDERS: the last day to pay, after free days or a renewal that didn't go through. From 9am, once.
  for s in
    select x.id, x.space_id, x.user_id, p.amount_kobo, p.currency, x.grace_ends_at,
           private.member_time_zone(x.space_id, x.user_id) as tz
      from public.subscriptions x
      join public.member_plans p on p.id = x.plan_id
     where x.status = 'past_due' and x.grace_ends_at > v_now and x.grace_ends_at <= v_now + interval '14 hours'
  loop
    continue when (v_now at time zone s.tz)::time < time '09:00';
    perform private.queue_notification(s.space_id, s.user_id, 'system', 'Last day to pay',
      'Pay ' || private.money_text(s.amount_kobo, s.currency) || ' on your Membership page by '
        || lower(to_char(s.grace_ends_at at time zone s.tz, 'FMHH12am'))
        || case when (s.grace_ends_at at time zone s.tz)::date = (v_now at time zone s.tz)::date then ' today. If not, today' else ' tomorrow. If not, that day' end
        || ' is missed and ticking is paused until you pay.',
      '/you/membership', 'grace-last:' || s.id || ':' || s.grace_ends_at::date, true);
  end loop;
  return v_count;
$n$);

drop function pg_temp.patch(regprocedure, text, text);
