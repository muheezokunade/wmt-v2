-- F-20 part 2 (#273): reminders are deduplicated per Space.
--
-- notifications_once was unique (user_id, dedupe_key), and the reminders job keys a member's morning
-- plan, nudge and lock warning by date only ('morning:2027-03-10'). A member of two Spaces therefore got
-- the first Space's reminder and the other Space's was silently dropped. The key formats stay as they
-- are, so rows already queued and the tests that read them are unchanged; only the uniqueness gains the
-- Space. Every other key already names its own row (a request, a renewal, a milestone), so this changes
-- nothing for them.

alter table public.notifications drop constraint notifications_once;
alter table public.notifications add constraint notifications_once unique (space_id, user_id, dedupe_key);

create or replace function private.queue_notification(p_space uuid, p_user uuid, p_kind text, p_title text, p_body text,
                                                      p_url text, p_key text, p_urgent boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key, urgent, send_after, push_status)
  values (p_space, p_user, p_kind, p_title, p_body, coalesce(p_url, '/today'), p_key, p_urgent,
          case when p_urgent then private.rules_now() else private.after_quiet_hours(p_space, p_user, private.rules_now()) end,
          case when (select push_enabled from public.profiles where id = p_user) then 'queued' else 'off' end)
  on conflict (space_id, user_id, dedupe_key) do nothing;
end;
$$;
revoke execute on function private.queue_notification(uuid, uuid, text, text, text, text, text, boolean) from public, anon, authenticated;
