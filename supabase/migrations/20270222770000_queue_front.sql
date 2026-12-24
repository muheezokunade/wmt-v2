-- QUEUE-FRONT (Reviewer, 24 Dec): two faults in the queue for reminder emails, found with 112 made-up members. No email is sent today:
-- no mail provider is connected (workers/notify/src/email.ts). This is so it's right before one is.
--
-- * It took the oldest ten, then passed over anyone who'd had their two for the day. They stayed at the front for three hours, so ten
--   of them held up everyone behind. Now they aren't taken in the first place. The same for anyone without a usable address.
-- * It could send "send it by 9am" after nine, or for a voice note already sent, and "one hour to the lock" after the lock.
--
-- Who gets which reminder, the two a day, and the words are the same. It replaces one function and holds no table.
create function private.email_in_time(n public.notifications, p_now timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  -- The keys are queue_due_notifications' own: item:<miss item>:<hours>h and lastcall:<day>. Any other reminder is always in time.
  select case
    when n.dedupe_key ~ '^item:[0-9a-f-]{36}:' then exists (
      select 1 from public.miss_items i where i.id = substr(n.dedupe_key, 6, 36)::uuid and i.status = 'open' and i.due_at > p_now)
    when n.dedupe_key ~ '^lastcall:\d{4}-\d{2}-\d{2}$' then p_now < private.lock_at(n.space_id, n.user_id, substr(n.dedupe_key, 10)::date)
    else true end
$$;
revoke all on function private.email_in_time(public.notifications, timestamptz) from public, anon, authenticated;

do $$
declare
  fn constant regprocedure := 'public.claim_emails(integer)';
  def text := pg_get_functiondef(fn);
  was constant text := 'and x.send_after <= v_now
     order by x.send_after';
begin
  if (length(def) - length(replace(def, was, ''))) <> length(was) then
    raise exception 'QUEUE-FRONT: % has changed; update this migration', fn;
  end if;
  execute replace(def, was, 'and x.send_after <= v_now
       -- QUEUE-FRONT: nobody who has had their two, and nothing that comes too late. The loop still counts, for two in one run.
       and (select count(*) from public.notifications s
             where s.user_id = x.user_id and s.id <> x.id and s.email_status in (''queued'', ''sent'')
               and coalesce(s.email_claimed_at, s.created_at) > v_now - interval ''24 hours'') < 2
       and exists (select 1 from auth.users u where u.id = x.user_id and u.email ~ ''^[^@[:space:]]+@[^@[:space:]]+$'')
       and private.email_in_time(x, v_now)
     order by x.send_after');
end $$;
