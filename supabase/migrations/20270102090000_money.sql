-- G-09 · C17. A member's personal tracker uses integer kobo and is never shared with the Space.
create table public.money_entries (
  id uuid primary key,
  space_id uuid not null,
  user_id uuid not null,
  kind text not null check (kind in ('spent','income','saved')),
  amount_kobo bigint not null check (amount_kobo between 1 and 999999999999999),
  category text not null check (char_length(btrim(category)) between 1 and 120),
  note text not null default '' check (char_length(note) <= 2000),
  entry_on date not null check (isfinite(entry_on)),
  created_at timestamptz not null default now(),
  foreign key (space_id,user_id) references public.memberships (space_id,user_id) on delete cascade
);
create index money_entries_member_date on public.money_entries (space_id,user_id,entry_on desc,created_at desc,id);

create table public.money_months (
  space_id uuid not null,
  user_id uuid not null,
  month date not null check (isfinite(month) and extract(day from month) = 1),
  budget_kobo bigint check (budget_kobo between 0 and 999999999999999),
  income_target_kobo bigint check (income_target_kobo between 0 and 999999999999999),
  savings_target_kobo bigint check (savings_target_kobo between 0 and 999999999999999),
  note text not null default '' check (char_length(note) <= 2000),
  primary key (space_id,user_id,month),
  foreign key (space_id,user_id) references public.memberships (space_id,user_id) on delete cascade
);

create table public.money_budget_items (
  space_id uuid not null,
  user_id uuid not null,
  month date not null,
  category text not null check (char_length(btrim(category)) between 1 and 120),
  amount_kobo bigint not null check (amount_kobo between 0 and 999999999999999),
  primary key (space_id,user_id,month,category),
  foreign key (space_id,user_id,month) references public.money_months (space_id,user_id,month) on delete cascade
);

create table public.money_goals (
  id uuid primary key,
  space_id uuid not null,
  user_id uuid not null,
  kind text not null check (kind in ('saving','debt','amount','habit')),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  target_kobo bigint check (target_kobo between 0 and 999999999999999),
  progress_kobo bigint not null default 0 check (progress_kobo between 0 and 999999999999999),
  due_on date check (isfinite(due_on)),
  note text not null default '' check (char_length(note) <= 2000),
  created_at timestamptz not null default now(),
  foreign key (space_id,user_id) references public.memberships (space_id,user_id) on delete cascade,
  check (kind = 'habit' or coalesce(target_kobo,0) > 0)
);
create index money_goals_member on public.money_goals (space_id,user_id,created_at);

-- Keep source records that have no direct replacement, including account balances and custom
-- legacy fields. This is member data and follows the same ownership and deletion rules.
create table public.money_legacy_rows (
  space_id uuid not null,
  user_id uuid not null,
  source_table text not null,
  source_id uuid not null,
  payload jsonb not null,
  primary key (space_id,user_id,source_table,source_id),
  unique (space_id,source_table,source_id),
  foreign key (space_id,user_id) references public.memberships (space_id,user_id) on delete cascade
);

create function private.can_use_money(p_space uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_member(p_space) and exists (
    select 1 from public.space_settings where space_id = p_space and module_money
  )
$$;
revoke execute on function private.can_use_money(uuid) from public,anon;
grant execute on function private.can_use_money(uuid) to authenticated;

do $$
declare t text;
begin
  foreach t in array array['money_entries','money_months','money_budget_items','money_goals','money_legacy_rows'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from anon, authenticated',t);
    execute format('grant select on public.%I to authenticated',t);
    execute format('create policy own_money on public.%I for select to authenticated using
      (user_id = (select private.current_user_id()) and private.can_use_money(space_id))',t);
  end loop;
end $$;

create function public.save_money_entry(p_space uuid,p_id uuid,p_kind text,p_amount_kobo bigint,p_category text,p_note text,p_date date)
returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_money(p_space) then raise exception 'money_not_available' using errcode = '42501'; end if;
  if p_date > (private.rules_now() at time zone private.member_time_zone(p_space,u))::date then
    raise exception 'money_date_future' using errcode = '22023';
  end if;
  insert into public.money_entries (id,space_id,user_id,kind,amount_kobo,category,note,entry_on)
  values (p_id,p_space,u,p_kind,p_amount_kobo,btrim(p_category),btrim(coalesce(p_note,'')),p_date)
  on conflict (id) do update set kind = excluded.kind, amount_kobo = excluded.amount_kobo, category = excluded.category,
    note = excluded.note, entry_on = excluded.entry_on
    where money_entries.space_id = p_space and money_entries.user_id = u;
  if not found then raise exception 'money_entry_not_available' using errcode = '42501'; end if;
end $$;

create function public.save_money_month(p_space uuid,p_month date,p_budget bigint,p_income bigint,p_savings bigint,p_note text,p_section text)
returns void language plpgsql security definer set search_path = '' as $$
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
end $$;

create function public.set_money_budget_item(p_space uuid,p_month date,p_category text,p_amount bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_money(p_space) then raise exception 'money_not_available' using errcode = '42501'; end if;
  insert into public.money_months (space_id,user_id,month) values (p_space,u,p_month) on conflict do nothing;
  insert into public.money_budget_items (space_id,user_id,month,category,amount_kobo)
  values (p_space,u,p_month,btrim(p_category),p_amount)
  on conflict (space_id,user_id,month,category) do update set amount_kobo = excluded.amount_kobo;
end $$;

create function public.save_money_goal(p_space uuid,p_id uuid,p_kind text,p_title text,p_target bigint,p_progress bigint,p_due date,p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_money(p_space) then raise exception 'money_not_available' using errcode = '42501'; end if;
  if p_kind <> 'habit' and p_target is null then raise exception 'money_target_required' using errcode = '22023'; end if;
  insert into public.money_goals (id,space_id,user_id,kind,title,target_kobo,progress_kobo,due_on,note)
  values (p_id,p_space,u,p_kind,btrim(p_title),p_target,p_progress,p_due,btrim(coalesce(p_note,'')))
  on conflict (id) do update set kind = excluded.kind, title = excluded.title, target_kobo = excluded.target_kobo,
    progress_kobo = excluded.progress_kobo, due_on = excluded.due_on, note = excluded.note
    where money_goals.space_id = p_space and money_goals.user_id = u;
  if not found then raise exception 'money_goal_not_available' using errcode = '42501'; end if;
end $$;

create function public.my_money(p_space uuid,p_month date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
end $$;

-- One atomic, retryable import per member. Only a migration operator can call it.
create function public.import_legacy_money(p_space uuid,p_member uuid,p_legacy_user uuid,p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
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
end $$;

revoke execute on function public.import_legacy_money(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.import_legacy_money(uuid,uuid,uuid,jsonb) to service_role;
revoke execute on function public.save_money_entry(uuid,uuid,text,bigint,text,text,date),
  public.save_money_month(uuid,date,bigint,bigint,bigint,text,text),public.set_money_budget_item(uuid,date,text,bigint),
  public.save_money_goal(uuid,uuid,text,text,bigint,bigint,date,text),public.my_money(uuid,date) from public,anon;
grant execute on function public.save_money_entry(uuid,uuid,text,bigint,text,text,date),
  public.save_money_month(uuid,date,bigint,bigint,bigint,text,text),public.set_money_budget_item(uuid,date,text,bigint),
  public.save_money_goal(uuid,uuid,text,text,bigint,bigint,date,text),public.my_money(uuid,date) to authenticated;

-- Retain access to every legacy finance record in the member’s own data download.
create or replace function public.export_my_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_out jsonb := jsonb_build_object('exported_at', now(), 'account_id', v_user);
  v_rows jsonb;
  v_item record;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  -- (table, the condition that makes a row the member's own)
  for v_item in
    select * from (values
      ('profiles',             'id = $1'),
      ('memberships',          'user_id = $1'),
      ('goals',                'owner_id = $1'),
      ('tasks',                'owner_id = $1'),
      ('buddy_family_members', 'user_id = $1'),
      ('buddy_pairs',          'member_a = $1 or member_b = $1'),
      ('files',                'owner_id = $1'),
      ('billing_customers',    'user_id = $1'),
      ('subscriptions',        'user_id = $1'),
      ('invoices',             'user_id = $1'),
      ('payments',             'user_id = $1'),
      ('money_entries',        'user_id = $1'),
      ('money_months',         'user_id = $1'),
      ('money_budget_items',   'user_id = $1'),
      ('money_goals',          'user_id = $1'),
      ('money_legacy_rows',    'user_id = $1')
    ) as t(tbl, own)
  loop
    continue when to_regclass('public.' || v_item.tbl) is null;   -- not built yet
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where %s', v_item.tbl, v_item.own)
      into v_rows using v_user;
    v_out := v_out || jsonb_build_object(v_item.tbl, v_rows);
  end loop;
  -- Saved cards (payment_methods) are left out: their authorization codes are never exported.
  return v_out;
end;
$$;
