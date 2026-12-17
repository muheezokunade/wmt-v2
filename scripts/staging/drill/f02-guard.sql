-- F-02 step 2 drill (#478): prints how many reminders a drill run could claim (due within 2 minutes,
-- or being sent) for a member with a device other than the fake push service. The drill only goes on
-- while it is 0, so no real phone gets a push from it. Checked before every trigger.
\set ON_ERROR_STOP on
select count(*)
  from public.notifications n
 where (n.push_status = 'queued' and n.send_after <= now() + interval '2 minutes'
        or n.push_status = 'sending')
   and exists (select 1 from public.push_subscriptions s
                where s.user_id = n.user_id and s.endpoint not like :'sink' || '/drill/%');
