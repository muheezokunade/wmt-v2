-- Undo SAME-DATE (20270222996500) by itself. Run as a one-off: psql -v ON_ERROR_STOP=1 -1 -f. Afterwards remove its row from
-- supabase_migrations.schema_migrations. The two functions go back to the late renewal starting on the day it's paid;
-- each piece it changed must be found exactly as many times as it put it in, so nothing a later update added is touched.
-- Dates already given stay as they are (a month it kept on its date stays on it); the column it added goes.
create function pg_temp.unpatch(p_fn regprocedure, p_new text, p_old text, p_times integer) returns void language plpgsql as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_new, ''))) / length(p_new);
begin
  if v_n <> p_times then raise exception 'SAME-DATE undo: % is not as SAME-DATE left it (a piece found % times, not %)', p_fn, v_n, p_times; end if;
  execute replace(v_def, p_new, p_old);
end $$;

select pg_temp.unpatch('public.apply_payment_success(text, jsonb)',
  'set status = ''active'', current_period_start = v_start, same_date_from = v_from,',
  'set status = ''active'', current_period_start = v_start,', 1);
select pg_temp.unpatch('public.apply_payment_success(text, jsonb)',
  'select x.o_start, x.o_end, x.o_from into v_start, v_end, v_from from private.same_date_period(v_sub, v_paid_at, v_months) x;   -- FREE-DAYS, SAME-DATE',
  'v_start := greatest(v_paid_at, v_sub.current_period_end, private.trial_end(v_sub));   -- FREE-DAYS', 1);
-- v_end now appears only where SAME-DATE put it (five places, plus its declaration).
select pg_temp.unpatch('public.apply_payment_success(text, jsonb)',
  E'  v_months integer;\n  v_end timestamptz;    -- SAME-DATE\n  v_from timestamptz;   -- SAME-DATE\n',
  E'  v_months integer;\n', 1);
select pg_temp.unpatch('public.apply_payment_success(text, jsonb)', 'v_end', 'v_start + make_interval(months => v_months)', 5);

select pg_temp.unpatch('public.admin_mark_membership_paid(uuid, uuid, text, bigint)',
  'set status = ''active'', current_period_start = v_start, same_date_from = v_from, current_period_end = v_end,',
  'set status = ''active'', current_period_start = v_start, current_period_end = v_end,', 1);
select pg_temp.unpatch('public.admin_mark_membership_paid(uuid, uuid, text, bigint)',
  'select x.o_start, x.o_end, x.o_from into v_start, v_end, v_from from private.same_date_period(v_sub, v_now, v_plan.interval_months) x;   -- FREE-DAYS, SAME-DATE',
  E'v_start := greatest(v_now, v_sub.current_period_end, private.trial_end(v_sub));   -- FREE-DAYS\n  v_end := v_start + make_interval(months => v_plan.interval_months);', 1);
select pg_temp.unpatch('public.admin_mark_membership_paid(uuid, uuid, text, bigint)',
  E'  v_end timestamptz;\n  v_from timestamptz;   -- SAME-DATE\n',
  E'  v_end timestamptz;\n', 1);
drop function pg_temp.unpatch(regprocedure, text, text, integer);

drop function private.same_date_period(public.subscriptions, timestamptz, integer);
alter table public.subscriptions drop column same_date_from;
