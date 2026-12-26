-- NOTICES-WAIT (Reviewer, 24 Dec). Two notices about the membership fee:
-- 1. "Your membership is due" and "Your membership payment didn't go through" wait for the end of the quiet hours. A fee due at
--    midnight on 1 January was announced at 00:01. They stay urgent: only an urgent notice is emailed to someone with no phone
--    signed up for notices, and it doesn't count towards the day's limit. Nothing else about them changes.
-- 2. "Last day to pay" said "today is missed" to someone whose days don't count yet, because they haven't accepted the rules.
-- It replaces three functions, adds one, and holds no table.

-- queue_notification, but nobody is woken by it: an urgent notice still waits for the end of the quiet hours.
create function private.queue_notification_by_day(p_space uuid, p_user uuid, p_kind text, p_title text, p_body text, p_url text, p_key text, p_urgent boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.queue_notification(p_space, p_user, p_kind, p_title, p_body, p_url, p_key, p_urgent);
  update public.notifications set send_after = private.after_quiet_hours(p_space, p_user, send_after)
   where space_id = p_space and user_id = p_user and dedupe_key = p_key and push_status in ('queued', 'off')
     and send_after < private.after_quiet_hours(p_space, p_user, send_after);
end $$;
revoke all on function private.queue_notification_by_day(uuid, uuid, text, text, text, text, text, boolean) from public, anon, authenticated;

do $$
declare
  c record;
  def text;
begin
  for c in select * from (values
    ('public.claim_renewals(integer)'::regprocedure,
     $a$private.queue_notification(r.space_id, r.user_id, 'system', 'Your membership is due',$a$,
     $b$private.queue_notification_by_day(r.space_id, r.user_id, 'system', 'Your membership is due',$b$),
    ('private.renewal_missed(uuid,text)'::regprocedure,
     $a$private.queue_notification(s.space_id, s.user_id, 'system', 'Your membership payment didn''t go through',$a$,
     $b$private.queue_notification_by_day(s.space_id, s.user_id, 'system', 'Your membership payment didn''t go through',$b$),
    ('private.trial_payments()'::regprocedure,
     $a$then ' today. If not, today' else ' tomorrow. If not, that day' end
        || ' is missed and ticking is paused until you pay.',$a$,
     $b$then ' today. If not, ' else ' tomorrow. If not, ' end
        || case when not private.counts_on(s.space_id, s.user_id, (s.grace_ends_at at time zone s.tz)::date) then ''
                when (s.grace_ends_at at time zone s.tz)::date = (v_now at time zone s.tz)::date then 'today is missed and '
                else 'that day is missed and ' end
        || 'ticking is paused until you pay.',$b$)) x (fn, was, now)
  loop
    def := pg_get_functiondef(c.fn);
    if length(def) - length(replace(def, c.was, '')) <> length(c.was) then
      raise exception 'NOTICES-WAIT: % has changed; update this migration', c.fn;
    end if;
    execute replace(def, c.was, c.now);
  end loop;
end $$;
