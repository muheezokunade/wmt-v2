-- FIRST-DAY-PERFECT (Muheez said yes in chat, 2 January 2027). Run ONCE, by hand, after 20270222997597.
-- Members who finished every action of their own on 1 January but whose day was kept as 'met' under the old rule, because the
-- day was closed before the rule changed. Each is worked out again by the app's own close, so the coins, XP, streak and the
-- buddy's coin follow as they always do. All or nothing: it stops unless it finds exactly the number looked up before.
-- It names nobody, and prints two counts.
\set ON_ERROR_STOP on
begin;
set local statement_timeout = '50s';
set local lock_timeout = '5s';

create temp table fdp on commit drop as
select r.space_id, r.user_id, r.day
  from public.day_results r
  join public.spaces s on s.id = r.space_id and s.slug = 'wmt'
  cross join lateral private.prayers_apart_judge(r.space_id, r.user_id, r.day, r.blocked) j
 where r.day = date '2027-01-01' and r.status = 'met' and not r.blocked and j.status::text = 'perfect';

-- Every other result of that day, to prove that none of them moves.
create temp table fdp_rest on commit drop as
select r.space_id, r.user_id, r.status, r.tasks_total, r.tasks_done, r.must_missed, r.blocked
  from public.day_results r join public.spaces s on s.id = r.space_id and s.slug = 'wmt'
 where r.day = date '2027-01-01' and not exists (select 1 from fdp where fdp.user_id = r.user_id);

do $$
declare x record; n int; v public.day_status;
begin
  select count(*) into n from fdp;
  if n <> 5 then raise exception 'FIRST-DAY-PERFECT: expected 5, found %. Nothing was changed.', n; end if;
  for x in select * from fdp order by user_id loop
    v := private.close_member_day(x.space_id, x.user_id, x.day);
    if v is distinct from 'perfect' then raise exception 'FIRST-DAY-PERFECT: a day came out as something else. Nothing was changed.'; end if;
  end loop;
  if exists (select 1 from fdp_rest o join public.day_results r on r.space_id = o.space_id and r.user_id = o.user_id and r.day = date '2027-01-01'
              where (r.status, r.tasks_total, r.tasks_done, r.must_missed, r.blocked) is distinct from (o.status, o.tasks_total, o.tasks_done, o.must_missed, o.blocked))
  then raise exception 'FIRST-DAY-PERFECT: somebody else''s day moved. Nothing was changed.'; end if;
end $$;

select (select count(*) from fdp) as made_perfect, (select count(*) from fdp_rest) as left_as_they_were;
commit;
