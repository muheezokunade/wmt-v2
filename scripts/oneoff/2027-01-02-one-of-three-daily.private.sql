-- A member asked WMT for this (2 January 2027): the same action was on their list three times. Keeps one and ends the two others
-- from today. Nothing already closed changes, and it stops if one that ends was ticked today.
-- The member and the actions are found by hashes, so nobody is named here. All or nothing; a second run refuses. RUN ONCE.
begin;
set local statement_timeout = '30s';
set local lock_timeout = '5s';
do $$
declare
  v_space uuid; v_user uuid; v_keep public.tasks; v_end uuid[]; v_titles integer; v_n integer;
  c_day constant date := '2027-01-02';
begin
  if (now() at time zone 'Africa/Lagos')::date <> c_day then raise exception 'only on 2 January'; end if;
  select m.space_id, m.user_id into strict v_space, v_user from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
   where md5(m.user_id::text) = '9bc35d243a397e8df773fbccbeed03cb';
  perform private.lock_member_day(v_space, v_user, c_day);
  if exists (select 1 from public.day_results where space_id = v_space and user_id = v_user and day = c_day) then raise exception 'the day has closed'; end if;
  select * into strict v_keep from public.tasks where space_id = v_space and owner_id = v_user and left(md5(series_id::text), 8) = '89d79f34'
     and effective_from <= c_day and effective_to is null;
  select array_agg(id), count(*) filter (where title = v_keep.title) into v_end, v_titles from public.tasks
   where space_id = v_space and owner_id = v_user and left(md5(series_id::text), 8) in ('bcf97901', 'b774a0fa') and effective_from < c_day and effective_to is null;
  if coalesce(cardinality(v_end), 0) <> 2 or v_titles <> 2 then raise exception 'expected two of the same name, found %', coalesce(cardinality(v_end), 0); end if;
  if exists (select 1 from public.task_days where task_id = any (v_end) and day > c_day) then raise exception 'ticked ahead'; end if;
  if exists (select 1 from public.task_days where task_id = any (v_end) and day = c_day and done) then
    raise exception 'one that ends was ticked today: look first';
  end if;
  update public.tasks set effective_to = c_day - 1 where id = any (v_end);
  get diagnostics v_n = row_count;
  if v_n <> 2 then raise exception 'expected 2, changed %', v_n; end if;
  if (select count(*) from public.tasks where space_id = v_space and owner_id = v_user and title = v_keep.title and builtin is null
        and effective_from <= c_day and (effective_to is null or effective_to >= c_day)) <> 1 then raise exception 'not one left'; end if;
  raise notice 'kept 1, ended 2';
end;
$$;
commit;
