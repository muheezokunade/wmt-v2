-- public.save_money_month(p_space uuid, p_month date, p_budget bigint, p_income bigint, p_savings bigint, p_note text, p_section text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270102090000_money.sql

CREATE OR REPLACE FUNCTION public.save_money_month(p_space uuid, p_month date, p_budget bigint, p_income bigint, p_savings bigint, p_note text, p_section text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_money(p_space) then raise exception 'money_not_available' using errcode = '42501'; end if;
  if p_section is null or p_section not in ('budget','plan') then raise exception 'money_invalid_section' using errcode = '22023'; end if;
  insert into public.money_months (space_id,user_id,month,budget_kobo,income_target_kobo,savings_target_kobo,note)
  values (p_space,u,p_month,
    case when p_section = 'budget' then p_budget end,
    case when p_section = 'plan' then p_income end,
    case when p_section = 'plan' then p_savings end,
    case when p_section = 'plan' then btrim(coalesce(p_note,'')) else '' end)
  on conflict (space_id,user_id,month) do update set
    budget_kobo = case when p_section = 'budget' then excluded.budget_kobo else money_months.budget_kobo end,
    income_target_kobo = case when p_section = 'plan' then excluded.income_target_kobo else money_months.income_target_kobo end,
    savings_target_kobo = case when p_section = 'plan' then excluded.savings_target_kobo else money_months.savings_target_kobo end,
    note = case when p_section = 'plan' then excluded.note else money_months.note end;
end $function$;
