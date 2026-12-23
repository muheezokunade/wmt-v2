-- PAY-LATE (Muheez, 23 Dec): someone who sent a transfer and left was never told it arrived. Now one notice says so, with the
-- day they're paid up to. Only when it took over 30 minutes: before that they're on the page, which says so itself. Nothing is
-- sent for a payment that gave no month (paid twice, or after cancelling): those are for an admin to refund. No row changes,
-- and no rule about money.
create function private.say_late_payment(p_payment public.payments, p_until timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- The last day they've paid for, as Membership says it (paidUpTo in src/lib/membershipWords.ts), in their own time zone.
  v_last timestamp := (p_until at time zone private.member_time_zone(p_payment.space_id, p_payment.user_id)) - interval '1 day';
begin
  if private.rules_now() - p_payment.created_at <= interval '30 minutes' then return; end if;
  perform private.queue_notification(p_payment.space_id, p_payment.user_id, 'system', 'Your payment arrived',
    'You''re paid up to ' || to_char(v_last, case when p_until > private.rules_now() + interval '11 months' then 'FMDD FMMonth YYYY' else 'FMDD FMMonth' end) || '.',
    '/you/membership', 'payment-late:' || p_payment.id);
exception when others then
  -- This runs inside the payment itself, and a notice must never undo one.
  -- The code only: an error's own words can carry a member's details into a log.
  raise warning 'PAY-LATE: no notice for payment %: %', p_payment.id, sqlstate;
end;
$$;
revoke all on function private.say_late_payment(public.payments, timestamptz) from public, anon, authenticated;

do $$
declare
  v_fn regprocedure := 'public.apply_payment_success(text,jsonb)'::regprocedure;
  def text := pg_get_functiondef(v_fn);
  v_old text := $o$      if p.invoice_id is not null then
        -- F18-09:$o$;
begin
  if (length(def) - length(replace(def, v_old, ''))) <> length(v_old) then
    raise exception 'PAY-LATE: % has changed; update this migration', v_fn;
  end if;
  execute replace(def, v_old, $n$      -- PAY-LATE: it took long enough that they've left the page.
      perform private.say_late_payment(p, v_start + make_interval(months => v_months));
$n$ || v_old);
end $$;
