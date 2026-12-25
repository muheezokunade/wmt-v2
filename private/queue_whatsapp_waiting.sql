-- private.queue_whatsapp_waiting(p_space uuid, p_user uuid, p_now timestamp with time zone)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221720000_notif_123.sql
--   20270222600000_ticks_while_checked.sql
--   20270222790000_admin_waiting.sql

CREATE OR REPLACE FUNCTION private.queue_whatsapp_waiting(p_space uuid, p_user uuid, p_now timestamp with time zone)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_tz text;
  v_local timestamp;
  v_counts jsonb;
  v_lines text[] := '{}';
  v_room boolean := true;
  v_total integer := 0;
  v_part record;
begin
  if not exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = p_user
                   and m.status = 'active' and m.role in ('owner', 'admin')) then
    return 0;
  end if;
  select coalesce(c.default_time_zone, 'Africa/Lagos') into v_tz from public.space_settings c where c.space_id = p_space;
  v_local := p_now at time zone coalesce(v_tz, 'Africa/Lagos');
  -- From 21:00 in the Space's time, until midnight.
  if v_local::time < time '21:00' then return 0; end if;
  v_counts := private.admin_waiting(p_space, p_user);
  if v_counts is null then return 0; end if;
  for v_part in
    select n, label from (values
      (1, 'reports', 'reported post or message', 'reported posts and messages'),
      (2, 'missed', 'voice note or proof to confirm', 'voice notes and proofs to confirm'),
      (3, 'extensions', 'request for more time', 'requests for more time'),
      (4, 'requests', 'pause or action change', 'pauses and action changes'),
      (5, 'no_family', 'member with no family', 'members with no family'),
      (6, 'no_buddy', 'member with no buddy', 'members with no buddy'),
      (7, 'problems', 'problem reported', 'problems reported'),
      (8, 'shop', 'shop request', 'shop requests')
    ) as parts(place, key, one, many)
    cross join lateral (select coalesce((v_counts ->> parts.key)::int, 0) as n) c
    cross join lateral (select case when c.n = 1 then parts.one else parts.many end as label) l
    where c.n > 0
    order by parts.place
  loop
    v_total := v_total + v_part.n;
    -- The body holds 200 characters. Parts go in their order and stop at the first that doesn't fit whole, so the most
    -- urgent come first and nothing is cut mid-word; the title still gives the full total.
    if v_room and char_length(array_to_string(v_lines || format('%s %s', v_part.n, v_part.label), ' · ') || '.') <= 200 then
      v_lines := v_lines || format('%s %s', v_part.n, v_part.label);
    else
      v_room := false;
    end if;
  end loop;
  if v_total = 0 then return 0; end if;
  perform private.queue_notification(p_space, p_user, 'system',
    left(format('%s thing%s waiting for you', v_total, case when v_total = 1 then ' is' else 's are' end), 80),
    left(array_to_string(v_lines, ' · ') || '.', 200),
    '/admin', 'wa-waiting:' || v_local::date, false, 'voice_notes_waiting');
  return 1;
end;
$function$;
