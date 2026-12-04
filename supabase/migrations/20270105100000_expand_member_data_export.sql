-- G-10a: extend the member-owned export to journal, Learn and personal Qur’an rows.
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
      ('money_legacy_rows',    'user_id = $1'),
      ('journal_entries'      , 'user_id = $1'),
      ('learn_courses'        , 'user_id = $1'),
      ('learn_schedules'      , 'user_id = $1'),
      ('learn_lessons'        , 'user_id = $1'),
      ('learn_study_days'     , 'user_id = $1'),
      ('learn_breaks'         , 'user_id = $1'),
      ('learn_milestones'     , 'user_id = $1'),
      ('quran_profiles'       , 'user_id = $1'),
      ('quran_reading_days'   , 'user_id = $1'),
      ('quran_hifdh_logs'     , 'user_id = $1')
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

revoke execute on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;
