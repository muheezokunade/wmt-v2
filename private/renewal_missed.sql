-- private.renewal_missed(p_sub uuid, p_reason text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270120090000_renewals.sql
--   20270221780000_pay_beta_3_due_wording.sql
--   20270222285000_money_after_stopping.sql
--   20270222730000_notices_wait.sql
--   20270222940000_fee_deadline.sql
--   20270222950000_fee_words.sql

CREATE OR REPLACE FUNCTION private.renewal_missed(p_sub uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.subscriptions;
  v_due timestamptz;
begin
  select * into s from public.subscriptions where id = p_sub for update;
  if s.id is null or s.status in ('cancelled', 'ended') then return; end if;
  -- The due date is the first missed one (kept while retrying).
  -- FEE-DEADLINE: kept while retrying, and only then: from active, the due day is always the next charge, so a due
  -- day left over from an earlier month is never used (Reviewer, #830 10:57, 2).
  v_due := case when s.status = 'past_due' then coalesce(s.unpaid_since, s.next_charge_at, private.rules_now())
                else coalesce(s.next_charge_at, private.rules_now()) end;
  update public.subscriptions
     set status = 'past_due',
         failed_attempts = least(s.failed_attempts + 1, 10),
         unpaid_since = v_due,
         -- Never earlier than the deadline she already has (days away or a parked group moved it on).
         grace_ends_at = greatest(case when s.status = 'past_due' then s.grace_ends_at end, private.fee_deadline(s.space_id, s.user_id, v_due)),
         next_charge_at = case s.failed_attempts when 0 then v_due + interval '1 day'
                                                 when 1 then v_due + interval '3 days' end
   where id = s.id;
  -- PAY-BETA-3: a member with no reusable card was already told by claim_renewals that she is due (with the price);
  -- "didn't go through" is only for a card that was tried and refused.
  if s.failed_attempts = 0 and p_reason not like 'no reusable card%' then
    perform private.queue_notification_by_day(s.space_id, s.user_id, 'system', 'This month''s ' || coalesce((select private.money_text(p.amount_kobo, p.currency) from public.member_plans p where p.id = s.plan_id), 'payment')
                 || ' didn''t go through',
      'Renew from Membership by ' || private.deadline_words(s.space_id, s.user_id, private.fee_deadline(s.space_id, s.user_id, v_due))
        || case when private.paused_by_more_than_fee(s.space_id, s.user_id) then '.' else ' to keep ticking.' end, '/you/membership', 'renewal-failed:' || s.id || ':' || v_due::date, true);
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (s.space_id, null, 'subscription.renewal_missed', 'subscriptions', s.id,
          jsonb_build_object('attempt', s.failed_attempts + 1, 'reason', left(p_reason, 200)));
end;
$function$;
