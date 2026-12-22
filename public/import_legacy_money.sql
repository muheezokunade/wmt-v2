-- public.import_legacy_money(p_space uuid, p_member uuid, p_legacy_user uuid, p_rows jsonb)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270102090000_money.sql

CREATE OR REPLACE FUNCTION public.import_legacy_money(p_space uuid, p_member uuid, p_legacy_user uuid, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare archive_count integer; entry_count integer;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'money_import_operator_required' using errcode = '42501'; end if;
  if not exists (select 1 from public.memberships where space_id = p_space and user_id = p_member and status = 'active') then
    raise exception 'money_import_member_missing' using errcode = '22023';
  end if;
  if p_legacy_user is null or jsonb_typeof(p_rows) is distinct from 'array' or exists (
    select 1 from jsonb_array_elements(p_rows) j
    where (j->'row'->>'user_id')::uuid is distinct from p_legacy_user or (j->'row'->>'id' is null and j->>'table' is distinct from 'fin_reminder_preferences')
      or coalesce(j->>'table','') not in ('fin_accounts','fin_categories','fin_transactions','fin_budgets',
      'fin_budget_allocations','fin_savings_goals','fin_savings_contributions','fin_debts','fin_debt_payments',
      'fin_financial_goals','fin_reviews','fin_reminder_preferences')
  ) then raise exception 'money_invalid_import' using errcode = '22023'; end if;

  insert into public.money_legacy_rows (space_id,user_id,source_table,source_id,payload)
  select p_space,p_member,j->>'table',coalesce((j->'row'->>'id')::uuid,p_legacy_user),j->'row'
  from jsonb_array_elements(p_rows) j
  on conflict (space_id,user_id,source_table,source_id) do nothing;
  get diagnostics archive_count = row_count;

  insert into public.money_entries (id,space_id,user_id,kind,amount_kobo,category,note,entry_on,created_at)
  select a.source_id,p_space,p_member,
    case when a.source_table = 'fin_savings_contributions' or coalesce((a.payload->>'is_transfer')::boolean,false)
        or a.payload->>'category_name' = 'Savings Transfer' then 'saved'
      when a.payload->>'type' = 'income' then 'income' else 'spent' end,
    round((a.payload->>'amount')::numeric * 100)::bigint,
    left(coalesce(nullif(a.payload->>'category_name',''),case when a.source_table='fin_savings_contributions' then 'Savings' else 'Other' end),120),
    left(coalesce(a.payload->>'description',a.payload->>'notes',''),2000),
    (a.payload->>'date')::date,coalesce((a.payload->>'created_at')::timestamptz,now())
  from public.money_legacy_rows a
  left join public.money_legacy_rows account on account.space_id = a.space_id and account.user_id = a.user_id
    and account.source_table = 'fin_accounts' and account.source_id = nullif(a.payload->>'account_id','')::uuid
  where a.space_id = p_space and a.user_id = p_member and (
    (a.source_table = 'fin_transactions' and (
      nullif(a.payload->>'account_id','') is null or account.payload->>'currency' = 'NGN'
    ))
    or (a.source_table = 'fin_savings_contributions' and nullif(a.payload->>'transaction_id','') is null)
  ) on conflict (id) do nothing;
  get diagnostics entry_count = row_count;

  insert into public.money_months (space_id,user_id,month,budget_kobo,note)
  select p_space,p_member,(payload->>'month_start')::date,round((payload->>'overall_target')::numeric * 100)::bigint,left(coalesce(payload->>'notes',''),2000)
  from public.money_legacy_rows where space_id = p_space and user_id = p_member and source_table = 'fin_budgets'
  on conflict (space_id,user_id,month) do nothing;

  insert into public.money_budget_items (space_id,user_id,month,category,amount_kobo)
  select p_space,p_member,(b.payload->>'month_start')::date,left(a.payload->>'category_name',120),round((a.payload->>'planned')::numeric * 100)::bigint
  from public.money_legacy_rows a join public.money_legacy_rows b on b.space_id = a.space_id and b.user_id = a.user_id
    and b.source_table = 'fin_budgets' and b.source_id = (a.payload->>'budget_id')::uuid
  where a.space_id = p_space and a.user_id = p_member and a.source_table = 'fin_budget_allocations'
  on conflict (space_id,user_id,month,category) do nothing;

  insert into public.money_goals (id,space_id,user_id,kind,title,target_kobo,progress_kobo,due_on,note,created_at)
  select source_id,p_space,p_member,
    case source_table when 'fin_savings_goals' then 'saving' when 'fin_debts' then 'debt'
      else case when payload->>'goal_type' = 'behavior' or coalesce((payload->>'target_amount')::numeric,0) <= 0 then 'habit' else 'amount' end end,
    left(coalesce(payload->>'title',payload->>'name'),120),
    round(coalesce((payload->>'target_amount')::numeric,(payload->>'original_amount')::numeric) * 100)::bigint,
    round(least(9999999999999.99,greatest(0,coalesce((payload->>'current_amount')::numeric,
      (payload->>'original_amount')::numeric - (payload->>'current_balance')::numeric,(payload->>'current_progress')::numeric,0))) * 100)::bigint,
    coalesce((payload->>'deadline')::date,(payload->>'due_date')::date,(payload->>'end_date')::date),
    left(coalesce(nullif(payload->>'notes',''),payload->>'target_behavior',''),2000),
    coalesce((payload->>'created_at')::timestamptz,now())
  from public.money_legacy_rows where space_id = p_space and user_id = p_member
    and source_table in ('fin_savings_goals','fin_debts','fin_financial_goals')
  on conflict (id) do nothing;

  return jsonb_build_object('source_rows_inserted',archive_count,'money_entries_inserted',entry_count);
end $function$;
