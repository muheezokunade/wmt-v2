-- DAY-ONE (#27, Claude 9's walk, 23 Dec): the morning after a missed day, the notification said "You owe a 5-minute voice
-- note and the proof of a ₦5,000 donation by 9am". Only the voice note is due then; the donation has its own 72 hours.
-- Each thing now has its own deadline, with the weekday when it isn't today. The rest is as in NOTIF-3.
create or replace function private.queue_missed_morning(p_space uuid, p_user uuid, p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tz text := private.member_time_zone(p_space, p_user);
  v_local timestamp := p_now at time zone v_tz;
  v_yesterday date := (p_now at time zone v_tz)::date - 1;
  v_owe text;
begin
  -- Her morning window, as for the morning plan.
  if v_local::time < time '05:30' or v_local::time >= time '09:00' then return 0; end if;
  if not exists (select 1 from public.day_results r where r.space_id = p_space and r.user_id = p_user
                   and r.day = v_yesterday and r.status = 'missed') then
    return 0;
  end if;
  -- Nothing while a pardon is being decided.
  if exists (select 1 from public.pardon_requests q where q.space_id = p_space and q.member_id = p_user
               and q.day = v_yesterday and q.status = 'open') then
    return 0;
  end if;
  -- What she still owes for yesterday, soonest first. Things due together share their deadline.
  select string_agg(format('%s by %s%s', o.things, lower(to_char(o.due, 'FMHH12am')),
                           case when o.due::date = v_local::date then '' else to_char(o.due, ' Dy') end),
                    ', and ' order by o.due)
    into v_owe
    from (select i.due_at at time zone v_tz as due,
                 string_agg(case i.kind
                              when 'reflection_note' then format('a %s-minute voice note', greatest(1, ceil(coalesce(i.min_seconds, 120) / 60.0)::int))
                              when 'buddy_note' then format('a voice note to %s', coalesce(nullif(btrim(p.first_name), ''), 'your buddy'))
                              else format('the proof of a ₦%s donation', to_char(coalesce(i.amount_kobo, 0) / 100, 'FM999,999,990'))
                            end, ' and ' order by i.kind) as things
            from public.miss_items i
            left join public.profiles p on p.id = i.member_id
           where i.space_id = p_space and i.owner_id = p_user and i.day = v_yesterday and i.status = 'open' and i.due_at > p_now
           group by i.due_at) o;
  if v_owe is null then return 0; end if;
  perform private.queue_notification(p_space, p_user, 'system', 'Yesterday was missed',
    left(format('You owe %s.', v_owe), 200), '/today', 'missed-morning:' || v_yesterday, false, 'missed_day');
  return 1;
end;
$$;
