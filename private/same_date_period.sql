-- private.same_date_period(p_sub subscriptions, p_paid_at timestamp with time zone, p_months integer, OUT o_start timestamp with time zone, OUT o_end timestamp with time zone, OUT o_from timestamp with time zone)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222996500_same_date.sql

CREATE OR REPLACE FUNCTION private.same_date_period(p_sub subscriptions, p_paid_at timestamp with time zone, p_months integer, OUT o_start timestamp with time zone, OUT o_end timestamp with time zone, OUT o_from timestamp with time zone)
 RETURNS record
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
