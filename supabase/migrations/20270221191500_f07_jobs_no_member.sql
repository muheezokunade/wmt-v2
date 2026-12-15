-- F-07 (#27, 15 Dec): a notification for no member is skipped, not an error.
-- Since DEC-32 a subscription, invoice or payment outlives its account with user_id set null. Any job
-- that notified such a row failed with 23502 and rolled back its whole run: on staging one trialing
-- subscription with no account stopped wmt-trial-payments every hour, so no other member got a trial
-- reminder or a trial end. With no member there is nobody to tell, so the notification is dropped and
-- the job carries on (the trial still ends, the audit row is still written). Same body as
-- 20270221118000_f20_notifications.sql, with the guard first.
create or replace function private.queue_notification(p_space uuid, p_user uuid, p_kind text, p_title text, p_body text,
                                                      p_url text, p_key text, p_urgent boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user is null then
    return;
  end if;
  insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key, urgent, send_after, push_status)
  values (p_space, p_user, p_kind, p_title, p_body, coalesce(p_url, '/today'), p_key, p_urgent,
          case when p_urgent then private.rules_now() else private.after_quiet_hours(p_space, p_user, private.rules_now()) end,
          case when (select push_enabled from public.profiles where id = p_user) then 'queued' else 'off' end)
  on conflict (space_id, user_id, dedupe_key) do nothing;
end;
$$;
revoke execute on function private.queue_notification(uuid, uuid, text, text, text, text, text, boolean) from public, anon, authenticated;
