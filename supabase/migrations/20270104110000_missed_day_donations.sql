-- G-19 · C5. Only confirmed missed-day obligations count. Use the proof submission
-- date for the reporting period so a later admin review does not move the donation.
create function public.my_missed_donations(p_space uuid,p_page integer default 1)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  tz text := private.member_time_zone(p_space,u);
  v_today date := (private.rules_now() at time zone tz)::date;
  v_month date := date_trunc('month',v_today::timestamp)::date;
  v_offset bigint;
  v_result jsonb;
begin
  if not private.is_member(p_space) or not exists (
    select 1 from public.space_settings where space_id = p_space and module_money
  ) then raise exception 'donations_not_available' using errcode = '42501'; end if;
  if p_page is null or p_page < 1 then raise exception 'invalid_page' using errcode = '22023'; end if;
  v_offset := (p_page::bigint - 1) * 25;

  with items as materialized (
    select id,day,due_at,amount_kobo,status,
      (coalesce(submitted_at,confirmed_at) at time zone tz)::date as proof_date
    from public.miss_items
    where space_id = p_space and owner_id = u and member_id = u and kind = 'donation'
  ), paid as (
    select * from items where status = 'confirmed'
  ), totals as (
    select
      coalesce(sum(amount_kobo) filter (where proof_date = v_today),0)::text as today_total,
      count(*) filter (where proof_date = v_today) as today_count,
      coalesce(sum(amount_kobo) filter (where proof_date >= v_month and proof_date <= v_today),0)::text as month_total,
      count(*) filter (where proof_date >= v_month and proof_date <= v_today) as month_count,
      coalesce(sum(amount_kobo),0)::text as all_total, count(*) as all_count
    from paid
  ), rows as (
    select * from items order by day desc,id offset v_offset limit 25
  )
  select jsonb_build_object('time_zone',tz,'today',v_today,
    'periods',jsonb_build_object(
      'today',jsonb_build_object('amount',today_total,'count',today_count),
      'month',jsonb_build_object('amount',month_total,'count',month_count),
      'all',jsonb_build_object('amount',all_total,'count',all_count)),
    'unpaid',(select to_jsonb(i) from items i where status='open' order by due_at,id limit 1),
    'awaiting',(select count(*) from items where status='submitted'),
    'history',coalesce((select jsonb_agg(to_jsonb(r) order by r.day desc,r.id) from rows r),'[]'::jsonb),
    'more',(select count(*) > v_offset + 25 from items)
  ) into v_result from totals;
  return v_result;
end $$;

revoke execute on function public.my_missed_donations(uuid,integer) from public,anon;
grant execute on function public.my_missed_donations(uuid,integer) to authenticated;
