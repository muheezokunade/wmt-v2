-- G-20: the bell and the Notifications inbox (07 App Spec C13; canvas Notifications).
-- The inbox is D-08's notifications table, read through its RLS (a member sees only their own).
-- This adds the one write: marking items read, one, several or all. Only what has reached the
-- member (send_after has passed) can be read or counted, so a queued 5am reminder doesn't show
-- at 11pm.

create function public.mark_notifications_read(p_ids uuid[] default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_count integer;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  update public.notifications
     set read_at = now()
   where user_id = v_user and read_at is null and send_after <= now()
     and (p_ids is null or id = any (p_ids));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.mark_notifications_read(uuid[]) from public, anon;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;
