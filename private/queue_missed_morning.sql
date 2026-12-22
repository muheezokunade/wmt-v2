-- private.queue_missed_morning(p_space uuid, p_user uuid, p_now timestamp with time zone)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221720000_notif_123.sql

CREATE OR REPLACE FUNCTION private.queue_missed_morning(p_space uuid, p_user uuid, p_now timestamp with time zone)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_tz text := private.member_time_zone(p_space, p_user);
  v_local timestamp := p_now at time zone v_tz;
  v_yesterday date := (p_now at time zone v_tz)::date - 1;
  v_owe text;
  v_due timestamptz;
begin
  -- Her morning window, as for the morning plan.
  if v_local::time < time '05:30' or v_local::time >= time '09:00' then return 0; end if;
  if not exists (select 1 from public.day_results r where r.space_id = p_space and r.user_id = p_user
                   and r.day = v_yesterday and r.status = 'missed') then
    return 0;
  end if;
  -- What she still owes for yesterday, and the soonest deadline. Nothing while a pardon is being decided.
  if exists (select 1 from public.pardon_requests q where q.space_id = p_space and q.member_id = p_user
               and q.day = v_yesterday and q.status = 'open') then
    return 0;
  end if;
  select string_agg(case i.kind
                      when 'reflection_note' then format('a %s-minute voice note', greatest(1, ceil(coalesce(i.min_seconds, 120) / 60.0)::int))
                      when 'buddy_note' then format('a voice note to %s', coalesce(nullif(btrim(p.first_name), ''), 'your buddy'))
                      else format('the proof of a ₦%s donation', to_char(coalesce(i.amount_kobo, 0) / 100, 'FM999,999,990'))
                    end, ' and ' order by i.due_at, i.kind),
         min(i.due_at)
    into v_owe, v_due
    from public.miss_items i
    left join public.profiles p on p.id = i.member_id
   where i.space_id = p_space and i.owner_id = p_user and i.day = v_yesterday and i.status = 'open' and i.due_at > p_now;
  if v_owe is null then return 0; end if;
  perform private.queue_notification(p_space, p_user, 'system', 'Yesterday was missed',
    left(format('You owe %s by %s.', v_owe, lower(to_char(v_due at time zone v_tz, 'FMHH12am'))), 200),
    '/today', 'missed-morning:' || v_yesterday, false, 'missed_day');
  return 1;
end;
$function$;
