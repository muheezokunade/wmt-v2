-- Undo SALAH-ALERTS (20270222997800) by itself, after the PR's code is reverted (the app and the notify Worker): the
-- sweep queues no salah alert, the bell counts every unread notice again, the claim is main's one-argument claim, and every
-- salah table, function, queued alert and the salah_alerts flag go. The members' own "salah" switches
-- (notification_settings, topic 'salah') are deleted too: without the feature they mean nothing.
-- Run as one transaction. It stops, changing nothing, if a later update has changed these functions since.
begin;

do $undo$
declare
  v_old text;
  v_new text;
begin
  v_old := pg_get_functiondef('private.queue_due_notifications()'::regprocedure);
  v_new := replace(v_old, '
    v_queued := v_queued + private.queue_salah_alerts(m.space_id, m.user_id, v_now);   -- SALAH-ALERTS', '');
  if v_new = v_old then raise exception 'undo SALAH-ALERTS: queue_due_notifications has changed since; undo by hand'; end if;
  execute v_new;

  v_old := pg_get_functiondef('public.today_start(uuid, text)'::regprocedure);
  v_new := replace(v_old, $n$ and n.kind <> 'salah')$n$, ')');
  if v_new = v_old then raise exception 'undo SALAH-ALERTS: today_start has changed since; undo by hand'; end if;
  execute v_new;
end $undo$;

-- The claim, as main had it.
drop function public.claim_notification_batch(integer, boolean);
CREATE OR REPLACE FUNCTION public.claim_notification_batch(p_budget integer DEFAULT 50)
 RETURNS TABLE(id uuid, user_id uuid, title text, body text, url text, urgent boolean, devices jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_now timestamptz := private.rules_now();
  v_budget integer := least(greatest(coalesce(p_budget, 50), 3), 50);
  v_calls integer := 2; -- This claim and the one batch report.
  n record;
  v_devices jsonb;
  v_cost integer;
  v_omitted integer := 0;
begin
  for n in
    select x.* from public.notifications x
     where (x.push_status = 'queued' and x.send_after <= v_now)
        or (x.push_status = 'sending'
            and coalesce(x.push_claimed_at, x.send_after) <= v_now - interval '10 minutes')
     order by x.urgent desc, x.send_after, x.id
     limit 100
     for update skip locked
  loop
    exit when v_calls >= v_budget;
    -- The same rules as claim_notifications (A-03): daily cap, no device, too old, attempt limit.
    if not n.urgent and (select count(*) from public.notifications s
                          where s.user_id = n.user_id and s.push_status = 'sent' and not s.urgent
                            and s.sent_at > v_now - interval '24 hours') >= 3 then
      update public.notifications set push_status = 'capped' where public.notifications.id = n.id;
      continue;
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth)
              order by p.created_at desc, p.id desc), '[]'::jsonb)
      into v_devices from public.push_subscriptions p where p.user_id = n.user_id;
    if jsonb_array_length(v_devices) = 0 then
      update public.notifications set push_status = 'no_device' where public.notifications.id = n.id;
      continue;
    end if;
    if n.send_after < v_now - interval '3 hours' then
      update public.notifications x set push_status = 'expired', push_claimed_at = null where x.id = n.id;
      continue;
    end if;
    if n.push_attempts >= 3 then
      update public.notifications x set push_status = 'failed', push_claimed_at = null, error = 'delivery attempt limit reached'
       where x.id = n.id;
      continue;
    end if;
    v_cost := jsonb_array_length(v_devices);
    -- The beta sender reserves one claim and one report, leaving three pushes.
    -- Never cut a smaller list just to fill a partially occupied run.
    if v_budget = 5 and v_cost > 3 then
      if v_calls > 2 then
        continue;
      end if;
      v_omitted := v_cost - 3;
      v_devices := jsonb_build_array(v_devices->0, v_devices->1, v_devices->2);
      v_cost := 3;
    end if;
    if v_calls + v_cost > v_budget then
      if v_cost + 2 > 50 then
        update public.notifications x set push_status = 'failed', error = 'notification exceeds device budget'
         where x.id = n.id;
      end if;
      continue; -- Left queued for the next run.
    end if;
    v_calls := v_calls + v_cost;
    update public.notifications x
       set push_status = 'sending', push_claimed_at = v_now, push_attempts = x.push_attempts + 1
     where x.id = n.id;
    id := n.id; user_id := n.user_id; title := n.title; body := n.body; url := n.url; urgent := n.urgent; devices := v_devices;
    if v_omitted > 0 then
      raise log 'AUD-03: omitted % older push subscriptions', v_omitted;
    end if;
    return next;
  end loop;
end;
$function$;
revoke execute on function public.claim_notification_batch(integer) from public, anon, authenticated;
grant execute on function public.claim_notification_batch(integer) to service_role;

drop function public.salah_fanout(integer, integer);
drop function public.save_prayer_days(jsonb);
drop function public.prayer_days_wanted(integer);
drop function private.queue_salah_alerts(uuid, uuid, timestamptz);
drop function private.want_prayer_day(text, numeric, numeric, text, text, smallint, date);
drop function private.salah_may_send(uuid, uuid, date, text);
drop function private.salah_space(uuid);
drop function private.salah_place(uuid);
drop table private.salah_queue_days, private.salah_queued, private.prayer_wanted, private.prayer_days;

delete from public.notifications where kind = 'salah';
alter table public.notifications drop constraint notifications_kind_check,
  add constraint notifications_kind_check check (kind in ('morning', 'nudge', 'last_call', 'deadline', 'system'));
delete from public.notification_settings where topic = 'salah';

-- The flag, out of both lists.
delete from public.feature_flags where key = 'salah_alerts';
delete from public.platform_flags where key = 'salah_alerts';
do $undo$
declare v_list text;
begin
  select string_agg(quote_literal(m[1]), ', ' order by m[1]) into v_list
    from pg_catalog.pg_constraint c, regexp_matches(pg_catalog.pg_get_constraintdef(c.oid), '''([a-z0-9_]+)''', 'g') m
   where c.conname = 'platform_flags_key_check' and c.conrelid = 'public.platform_flags'::regclass and m[1] <> 'salah_alerts';
  execute 'alter table public.platform_flags drop constraint platform_flags_key_check, add constraint platform_flags_key_check check (key in (' || v_list || '))';
  execute 'alter table public.feature_flags drop constraint feature_flags_key_check, add constraint feature_flags_key_check check (key in (' || v_list || '))';
end $undo$;

commit;
