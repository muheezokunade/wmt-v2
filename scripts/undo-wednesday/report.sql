-- At the end: what each member did after the undo, how their days closed, and what they owe.
select to_char(at at time zone 'Africa/Lagos', 'DD Mon HH24:MI') || ' · ' || who || ' · ' || what || ' · ' || value from life.log
 where at >= :'resume'::timestamptz and not (what = 'tick' and value ~ '^[0-9]+ ticked$') order by at, who;
select 'ticks after the undo: ' || count(*) || ' times, all went through: ' || bool_and(value ~ '^[0-9]+ ticked$')
  from life.log where at >= :'resume'::timestamptz and what = 'tick' and who not in ('12', '15', '11');
select right(r.user_id::text, 2) || ' · ' || string_agg(to_char(r.day, 'DD') || ' ' || r.status, ', ' order by r.day)
  from public.day_results r where r.space_id = pg_temp.s() and r.day >= '2027-01-01' group by r.user_id order by 1;
select m.p || ' · ' || pg_temp.owes(m.p) from (select right(user_id::text, 2) as p from public.memberships where space_id = pg_temp.s()) m order by 1;
