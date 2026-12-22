-- public.set_money_budget_item(p_space uuid, p_month date, p_category text, p_amount bigint)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270102090000_money.sql

CREATE OR REPLACE FUNCTION public.set_money_budget_item(p_space uuid, p_month date, p_category text, p_amount bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_money(p_space) then raise exception 'money_not_available' using errcode = '42501'; end if;
  insert into public.money_months (space_id,user_id,month) values (p_space,u,p_month) on conflict do nothing;
  insert into public.money_budget_items (space_id,user_id,month,category,amount_kobo)
  values (p_space,u,p_month,btrim(p_category),p_amount)
  on conflict (space_id,user_id,month,category) do update set amount_kobo = excluded.amount_kobo;
end $function$;
