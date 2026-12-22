-- public.my_money(p_space uuid, p_month date)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270102090000_money.sql

CREATE OR REPLACE FUNCTION public.my_money(p_space uuid, p_month date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  u uuid := private.current_user_id();
  v_today date := (private.rules_now() at time zone private.member_time_zone(p_space,u))::date;
  v_month date;
  v_end date;
  v_result jsonb;
begin
  if not private.can_use_money(p_space) then raise exception 'money_not_available' using errcode = '42501'; end if;
  if p_month is not null and (not isfinite(p_month) or extract(day from p_month) <> 1) then
    raise exception 'money_invalid_month' using errcode = '22023';
  end if;
  select coalesce(p_month, date_trunc('month',max(entry_on)::timestamp)::date,date_trunc('month',v_today::timestamp)::date)
    into v_month from public.money_entries where space_id = p_space and user_id = u;
  v_end := (v_month + interval '1 month')::date;
  with entries as materialized (
    select id,kind,amount_kobo,category,note,entry_on,created_at from public.money_entries
    where space_id = p_space and user_id = u and entry_on >= v_month and entry_on < v_end
  ), total as (
    select coalesce(sum(amount_kobo) filter (where kind='spent'),0) as spent,
           coalesce(sum(amount_kobo) filter (where kind='income'),0) as income,
           coalesce(sum(amount_kobo) filter (where kind='saved'),0) as saved
      from entries
  )
  select jsonb_build_object('today',v_today,'month',v_month,
    'spent',total.spent::text,'income',total.income::text,'saved',total.saved::text,
    'months',coalesce((select jsonb_agg(mm.month order by mm.month desc) from (
      select distinct date_trunc('month',entry_on::timestamp)::date as month
        from public.money_entries where space_id = p_space and user_id = u
      union select month from public.money_months where space_id = p_space and user_id = u
      union select date_trunc('month',v_today::timestamp)::date
      union select v_month
    ) mm),'[]'::jsonb),
    'plan',(select to_jsonb(m) - 'space_id' - 'user_id' from public.money_months m
      where m.space_id = p_space and m.user_id = u and m.month = v_month),
    'budget_items',coalesce((select jsonb_agg(to_jsonb(budget_row) order by budget_row.category) from (
      select b.category,b.amount_kobo,coalesce(sum(e.amount_kobo),0)::text as spent_kobo
      from public.money_budget_items b left join entries e on b.category = e.category and e.kind = 'spent'
      where b.space_id = p_space and b.user_id = u and b.month = v_month group by b.category,b.amount_kobo
    ) budget_row),'[]'::jsonb),
    'recent',coalesce((select jsonb_agg(to_jsonb(e) - 'created_at' order by e.entry_on desc,e.created_at desc,e.id)
      from (select * from entries order by entry_on desc,created_at desc,id limit 50) e),'[]'::jsonb),
    'goals',coalesce((select jsonb_agg(to_jsonb(g) - 'space_id' - 'user_id' order by g.created_at)
      from public.money_goals g where g.space_id = p_space and g.user_id = u),'[]'::jsonb))
  into v_result from total;
  return v_result;
end $function$;
