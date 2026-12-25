-- SOLO rehearsal: before 20270222860000, keep a copy of my_day as it is now (rehearsal.my_day_before), so the timing after can
-- call the old and the new one by turns for each member, on the same data at the same moment. Local database only.
\set ON_ERROR_STOP on
do $$
declare d text := pg_get_functiondef('public.my_day(uuid)'::regprocedure);
begin
  if position('FUNCTION public.my_day(' in d) = 0 then raise exception 'my_day reads differently'; end if;
  execute replace(d, 'FUNCTION public.my_day(', 'FUNCTION rehearsal.my_day_before(');
  execute 'grant execute on function rehearsal.my_day_before(uuid) to authenticated';
end $$;
