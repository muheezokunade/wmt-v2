-- One-off, Muheez 20 Dec 23:18 ("Go ahead and do that"): make Sun 20 Dec a free day for WMT ("Moving day"),
-- the beta families' first day on v2. Runs the app's own add_free_day as Muheez (the owner), so the usual
-- re-close voids the day's missed-day items and protects streaks. Must run before midnight Lagos.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_owner uuid; v_n int;
begin
  select count(*), min(p.id::text)::uuid into v_n, v_owner
    from public.profiles p
    join public.memberships m on m.user_id = p.id and m.space_id = v_space and m.role = 'owner'
   where lower(p.first_name) = 'muheez';
  if v_n <> 1 then raise exception 'owner Muheez matches % members', v_n; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  perform public.add_free_day(v_space, date '2026-12-20', 'Moving day');
  raise notice 'Sun 20 Dec is a free day (Moving day)';
end $$;
reset role;
select count(*) filter (where status = 'open') as still_open, count(*) filter (where status = 'voided') as voided
  from public.miss_items where day = date '2026-12-20';
select status, count(*) from public.day_results where day = date '2026-12-20' group by status;
commit;
