-- D-08 email (tracker scope "Outbox, web push (VAPID), email"), SWITCHED OFF until Muheez picks a provider.
-- Who gets an email: only URGENT reminders (the lock warning, missed-day deadlines) for a member the push
-- sender found with NO device (push_status 'no_device'), sent within 3 hours, at most 2 a day per member.
-- So it can't flood anyone or use up the mail account's sign-in code quota. The notify Worker claims
-- with claim_emails and reports with report_email (service role only); claim_notifications and the push
-- sender are unchanged. A claim never reported is taken again after 10 minutes (A-03's lesson).

alter table public.notifications add column email_claimed_at timestamptz;

create function public.claim_emails(p_limit integer default 10)
returns table (id uuid, email text, title text, body text, url text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_now timestamptz := private.rules_now();
  n record;
  v_email text;
begin
  for n in
    select x.* from public.notifications x
     where x.urgent and x.push_status = 'no_device'
       and (x.email_status = 'off' or (x.email_status = 'queued' and x.email_claimed_at < v_now - interval '10 minutes'))
       and x.send_after > v_now - interval '3 hours' and x.send_after <= v_now
     order by x.send_after
     limit greatest(1, least(p_limit, 20))
     for update skip locked
  loop
    if (select count(*) from public.notifications s
         where s.user_id = n.user_id and s.id <> n.id and s.email_status in ('queued', 'sent')
           and coalesce(s.email_claimed_at, s.created_at) > v_now - interval '24 hours') >= 2 then
      continue;
    end if;
    select u.email into v_email from auth.users u where u.id = n.user_id;
    if v_email is null or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+$' then continue; end if;
    update public.notifications set email_status = 'queued', email_claimed_at = v_now where public.notifications.id = n.id;
    id := n.id; email := v_email; title := n.title; body := n.body; url := n.url;
    return next;
  end loop;
end;
$$;

create function public.report_email(p_id uuid, p_sent boolean, p_error text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.notifications
     set email_status = case when p_sent then 'sent' else 'failed' end,
         error = case when p_sent then error else left(coalesce(error || ' · ', '') || 'email: ' || coalesce(p_error, 'failed'), 300) end
   where id = p_id and email_status = 'queued';
$$;

revoke execute on function public.claim_emails(integer), public.report_email(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.claim_emails(integer), public.report_email(uuid, boolean, text) to service_role;
