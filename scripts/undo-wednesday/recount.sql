-- After the undo, the days closed under the Solah rule closed again under the old one, one member and day at a time, as
-- the runbook says (service role). What each member's 1 January says, and what they owe, before and after.
begin;
select pg_temp.at(:'resume'::timestamptz);
-- Every day from 1 January that closed missed, oldest first (12 missed the 30th under the old rule: not theirs to mend).
create temp table recount as
select right(r.user_id::text, 2) as p, r.user_id, r.day, r.status::text || ' ' || r.tasks_done || '/' || r.tasks_total as was
  from public.day_results r where r.space_id = pg_temp.s() and r.day >= '2027-01-01' and r.status = 'missed' and r.user_id <> pg_temp.u('12');
create temp table owed as select distinct p, pg_temp.owes(p) as owed from recount;
do $$ declare r record; begin
  for r in select * from recount order by day, p loop perform private.close_member_day(pg_temp.s(), r.user_id, r.day); end loop;
end $$;
select 'recount ' || c.p || ': ' || to_char(c.day, 'DD Mon') || ' ' || c.was || ' -> ' || r.status || ' ' || r.tasks_done || '/' || r.tasks_total
  from recount c join public.day_results r on r.space_id = pg_temp.s() and r.user_id = c.user_id and r.day = c.day order by c.p, c.day;
select 'owed ' || o.p || ': ' || o.owed || ' -> ' || pg_temp.owes(o.p) from owed o order by o.p;
commit;
