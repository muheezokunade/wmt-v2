-- SAME-DATE (Muheez, 28 Dec, through the Reviewer on #830 12:29): "The date stays." Someone due on 1 January who pays on
-- the 4th is due again on 1 February: the five days to pay are more time to pay, not extra days. Before this, a renewal
-- paid late started its month on the day it was paid, so paying on the last day every month moved the date on by five
-- days each time.
--   * A renewal paid after its due date, less than a whole month late (inside the days to pay, or after the last day once
--     ticking has paused): the new month starts on the date it was due, and runs to the same date that many months on
--     (3, 6 and 12-month plans too).
--   * Unpaid for a whole period or more (paid at or after the moment the month they'd be paying for would have ended, one
--     month on from the date, whatever the plan's length): a new month starts the day they pay, and that day becomes where
--     their dates count from. The edge is that moment itself, in the fee's own time (Lagos), not 30 days.
--   * Unchanged: paying early or on time (the new month follows the paid one), a saved card (charged on the date, so its
--     month starts on the date, without the minutes the charge took), a refund, and a first month, which still starts the
--     day they pay or, paid during the free days, when those end (the Terms).
--   * The end of a month: due on the 31st, then February, then March, the date comes back to the 31st. The day the dates
--     count from is kept in subscriptions.same_date_from; a date moved by whole days since (a pause made before
--     1 January, days away, a refund) counts from where it moved. Months are counted in Lagos time, the fee's own.
--   * NOBODY'S DATE CHANGES WHEN THIS RUNS: it changes only what a payment made after it does. Membership ("Paid up to"),
--     the "Your payment arrived" notice and the receipt's period follow from the dates by themselves; no words change.
-- Applies on #908's functions, with or without 20270222996000 (PAUSE-FEE) and 20270222997850 (LATE-PAYMENT-WORDS):
-- each piece it changes must be found exactly as many times as stated, or it stops. Its undo:
-- scripts/oneoff/2027-01-same-date-undo.sql.

alter table public.subscriptions add column if not exists same_date_from timestamptz;
comment on column public.subscriptions.same_date_from is
  'SAME-DATE (996500): the moment the renewal dates count from, so a 31st comes back after a short month. Only used while current_period_end is still a whole number of months after it.';

-- The month a payment gives: where it starts, where it ends, and the moment the dates count from.
create or replace function private.same_date_period(p_sub public.subscriptions, p_paid_at timestamptz, p_months integer,
                                                    out o_start timestamptz, out o_end timestamptz, out o_from timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_end timestamptz := p_sub.current_period_end;
  v_from timestamptz;
  v_n integer;
begin
  -- As before: the later of now, the end of the month already paid, and the end of the free days.
  o_start := greatest(p_paid_at, v_end, private.trial_end(p_sub));
  if v_end is not null and o_start in (v_end, p_paid_at) and p_paid_at >= v_end then o_start := v_end; end if;
  if v_end is not null and o_start = v_end then
    -- The moment the dates count from, if the end still falls a whole number of months after it, counted in the fee's
    -- own time (Lagos): so a 31st comes back after a short month, and a month that turns at midnight Lagos stays on its day.
    v_from := coalesce(p_sub.same_date_from, v_end);
    v_n := (extract(year from v_end at time zone 'Africa/Lagos') - extract(year from v_from at time zone 'Africa/Lagos'))::integer * 12
         + (extract(month from v_end at time zone 'Africa/Lagos') - extract(month from v_from at time zone 'Africa/Lagos'))::integer;
    if v_n < 0 or ((v_from at time zone 'Africa/Lagos') + make_interval(months => v_n)) at time zone 'Africa/Lagos' <> v_end then
      v_from := v_end;   -- moved by days since: it counts from where it is now
      v_n := 0;
    end if;
    -- SAME-DATE (Muheez, 28 Dec): paid after the date, the date stays, unless they're a whole period late: paid at or after
    -- the moment the period they'd be paying for would have ended (one month on from the date, whatever the plan's length),
    -- a new month starts the day they pay, and that moment is where their dates count from.
    if p_paid_at >= ((v_from at time zone 'Africa/Lagos') + make_interval(months => v_n + 1)) at time zone 'Africa/Lagos' then
      o_start := p_paid_at;
      o_from := p_paid_at;
      o_end := p_paid_at + make_interval(months => p_months);
    else
      o_from := v_from;
      o_end := ((v_from at time zone 'Africa/Lagos') + make_interval(months => v_n + p_months)) at time zone 'Africa/Lagos';
    end if;
  else
    o_from := o_start;
    o_end := o_start + make_interval(months => p_months);
  end if;
end $$;
revoke all on function private.same_date_period(public.subscriptions, timestamptz, integer) from public, anon, authenticated;

create function pg_temp.same_date_patch(p_fn regprocedure, p_old text, p_new text, p_times integer) returns void language plpgsql as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old);
begin
  if v_n <> p_times then
    raise exception 'SAME-DATE: % has changed (a piece found % times, not %); update this migration', p_fn, v_n, p_times;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- The payment.
select pg_temp.same_date_patch('public.apply_payment_success(text, jsonb)',
  E'  v_months integer;\n',
  E'  v_months integer;\n  v_end timestamptz;    -- SAME-DATE\n  v_from timestamptz;   -- SAME-DATE\n', 1);
select pg_temp.same_date_patch('public.apply_payment_success(text, jsonb)',
  'v_start := greatest(v_paid_at, v_sub.current_period_end, private.trial_end(v_sub));   -- FREE-DAYS',
  'select x.o_start, x.o_end, x.o_from into v_start, v_end, v_from from private.same_date_period(v_sub, v_paid_at, v_months) x;   -- FREE-DAYS, SAME-DATE', 1);
select pg_temp.same_date_patch('public.apply_payment_success(text, jsonb)',
  'v_start + make_interval(months => v_months)', 'v_end', 5);
select pg_temp.same_date_patch('public.apply_payment_success(text, jsonb)',
  'set status = ''active'', current_period_start = v_start,',
  'set status = ''active'', current_period_start = v_start, same_date_from = v_from,', 1);

-- A payment an owner records by hand.
select pg_temp.same_date_patch('public.admin_mark_membership_paid(uuid, uuid, text, bigint)',
  E'  v_end timestamptz;\n',
  E'  v_end timestamptz;\n  v_from timestamptz;   -- SAME-DATE\n', 1);
select pg_temp.same_date_patch('public.admin_mark_membership_paid(uuid, uuid, text, bigint)',
  E'v_start := greatest(v_now, v_sub.current_period_end, private.trial_end(v_sub));   -- FREE-DAYS\n  v_end := v_start + make_interval(months => v_plan.interval_months);',
  'select x.o_start, x.o_end, x.o_from into v_start, v_end, v_from from private.same_date_period(v_sub, v_now, v_plan.interval_months) x;   -- FREE-DAYS, SAME-DATE', 1);
select pg_temp.same_date_patch('public.admin_mark_membership_paid(uuid, uuid, text, bigint)',
  'set status = ''active'', current_period_start = v_start, current_period_end = v_end,',
  'set status = ''active'', current_period_start = v_start, same_date_from = v_from, current_period_end = v_end,', 1);

drop function pg_temp.same_date_patch(regprocedure, text, text, integer);
