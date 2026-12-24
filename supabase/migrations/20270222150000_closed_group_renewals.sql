-- CLOSED-GROUP (#27, Claude 7's find, 22 Dec): claim_renewals looked only at the subscription, never at the group.
-- (Reviewer, 22 Dec: and the two that follow it. payment_queue_age counted those members as waiting, so the payments
-- alert would go off and stay on; renewal_reminders still told them "N5,000 from your card" the day before.)
-- A due member of a closed (archived) or paused (suspended) group was picked up, and refuse_while_paused then refused
-- the payment row, so the whole batch failed: nobody in any group was renewed that run. Now only an open group's
-- members are claimed. Nothing is charged, owed or sent while a group is closed, and renewals carry on once it opens.
-- The platform pause already parks next_charge_at; this covers every other way a group stops being open.
-- Patched in place (pg_get_functiondef), so the DEACTIVATE change to the same function keeps working in either order.
do $$
declare
  v_def text := pg_get_functiondef('public.claim_renewals(integer)'::regprocedure);
  v_new text;
begin
  v_new := replace(v_def,
    $old$where s.status in ('active', 'past_due') and not s.cancel_at_period_end$old$,
    $new$where s.status in ('active', 'past_due') and not s.cancel_at_period_end
       -- CLOSED-GROUP: only an open group's members are renewed.
       and exists (select 1 from public.spaces sp where sp.id = s.space_id and sp.status = 'active')$new$);
  if v_new = v_def then raise exception 'CLOSED-GROUP: claim_renewals has changed; patch it by hand'; end if;
  execute v_new;
end $$;

-- The payments alert's age of the oldest renewal waiting: the same members claim_renewals can claim.
do $$
declare
  v_def text := pg_get_functiondef('public.payment_queue_age(text)'::regprocedure);
  v_new text;
begin
  v_new := replace(v_def,
    $old$where s.status in ('active', 'past_due') and not s.cancel_at_period_end$old$,
    $new$where s.status in ('active', 'past_due') and not s.cancel_at_period_end
       -- CLOSED-GROUP: only an open group's members are waiting to be renewed.
       and exists (select 1 from public.spaces sp where sp.id = s.space_id and sp.status = 'active')$new$);
  if v_new = v_def then raise exception 'CLOSED-GROUP: payment_queue_age has changed; patch it by hand'; end if;
  execute v_new;
end $$;

-- The day-before and week-before notices: none for a group that isn't open.
do $$
declare
  v_def text := pg_get_functiondef('private.renewal_reminders()'::regprocedure);
  v_old text := $old$where s.status = 'active' and not s.cancel_at_period_end and s.next_charge_at is not null$old$;
  v_new text;
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 2 then
    raise exception 'CLOSED-GROUP: renewal_reminders has changed; patch it by hand';
  end if;
  v_new := replace(v_def, v_old, v_old || $add$
              and exists (select 1 from public.spaces sp where sp.id = s.space_id and sp.status = 'active')$add$);
  execute v_new;
end $$;
