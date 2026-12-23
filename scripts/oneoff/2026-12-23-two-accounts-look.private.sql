-- Read-only (Muheez, 23 Dec): one member with two accounts: the moved one in WMT, and one they signed up with since, in a
-- group of their own. Everything each holds, before anything is brought together. Then the names more than one account uses.
-- Names nobody here. PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Delete after use.
begin transaction read only;
\x on
-- Every moved member beside a newer account of the same name: this one, and any others for Muheez to look at.
select a.first_name as moved_name, ua.email as moved_email, ua.last_sign_in_at as moved_seen, b.first_name as new_name, u.email as new_email, u.created_at as new_made,
       u.last_sign_in_at as new_seen, (select string_agg(sp.name || ' (' || mb.role || ', ' || mb.status || ')', ', ') from public.memberships mb join public.spaces sp on sp.id = mb.space_id where mb.user_id = b.id) as new_groups,
       (select count(*) from public.task_days d where d.owner_id = b.id and d.done) as new_ticks
  from public.spaces w
  join public.memberships ma on w.slug = 'wmt' and ma.space_id = w.id
  join public.profiles a on a.id = ma.user_id and exists (select 1 from migration.id_map m where m.old_table = 'users' and m.new_id = a.id)
  join auth.users ua on ua.id = a.id
  join public.profiles b on b.id <> a.id and lower(btrim(b.first_name)) = lower(btrim(a.first_name))
  join auth.users u on u.id = b.id and u.created_at >= timestamptz '2026-12-20 00:30+01'
 order by u.created_at;
-- Exactly one such pair, or this stops at the next query (\gset sets nothing for none, and fails for more).
with wmt as (select id from public.spaces where slug = 'wmt')
select a.id as moved, b.id as own, wmt.id as wmt
  from wmt
  join public.memberships ma on ma.space_id = wmt.id
  join public.profiles a on a.id = ma.user_id and exists (select 1 from migration.id_map m where m.old_table = 'users' and m.new_id = a.id)
  join public.profiles b on b.id <> a.id and lower(btrim(b.first_name)) = lower(btrim(a.first_name))
  join auth.users u on u.id = b.id and u.created_at >= timestamptz '2026-12-20 23:00+01' and u.created_at < timestamptz '2026-12-20 23:15+01'
 where exists (select 1 from public.memberships mb where mb.user_id = b.id and mb.role = 'owner')
   and not exists (select 1 from public.memberships mb where mb.user_id = b.id and mb.space_id = wmt.id)
\gset

select x.which, md5(x.id::text) as key, u.email, p.first_name, p.gender, p.time_zone, p.deletion_requested_at, u.created_at, u.last_sign_in_at, now() as checked_at,
       (select max(greatest(s.created_at, s.refreshed_at at time zone 'UTC')) from auth.sessions s where s.user_id = x.id) as last_used,
       (select jsonb_agg(jsonb_build_object('group', sp.name, 'key', md5(sp.id::text), 'role', m.role, 'status', m.status, 'made_it', sp.created_by = x.id,
                 'people', (select count(*) from public.memberships o where o.space_id = sp.id)))
          from public.memberships m join public.spaces sp on sp.id = m.space_id where m.user_id = x.id) as groups
  from (values ('moved', :'moved'::uuid), ('own', :'own'::uuid)) x(which, id)
  join auth.users u on u.id = x.id join public.profiles p on p.id = x.id;
\x off
select case g.owner_id when :'moved' then 'moved' else 'own' end as which, md5(g.id::text) as goal, g.month, g.pillar, g.title, g.target_value, g.target_unit, g.dropped_from, g.created_at
  from public.goals g where g.owner_id in (:'moved', :'own') and g.month >= date '2026-12-01' order by 1, g.month, g.title;
select case t.owner_id when :'moved' then 'moved' else 'own' end as which, md5(t.id::text) as action, md5(t.goal_id::text) as goal, t.builtin, t.title, t.schedule, t.days, t.anchor, t.at_time, t.must, t.amount, t.target, t.one_off, t.effective_from, t.effective_to
  from public.tasks t where t.owner_id in (:'moved', :'own') and (t.effective_to is null or t.effective_to >= date '2026-12-20') order by 1, t.builtin nulls last, t.title;
select case d.owner_id when :'moved' then 'moved' else 'own' end as which, d.day, t.builtin, t.title, md5(t.id::text) as action, d.done, d.ticked_at, d.synced_at
  from public.task_days d join public.tasks t on t.id = d.task_id
 where d.owner_id in (:'moved', :'own') and d.day >= date '2026-12-19' order by 1, d.day, t.builtin nulls last, t.title;
select case r.user_id when :'moved' then 'moved' else 'own' end as which, r.day, r.status, r.tasks_done, r.tasks_total, r.pct, r.must_missed, r.blocked, r.closed_at, r.corrected_at,
       exists (select 1 from public.missed_day_undos u where u.user_id = r.user_id and u.space_id = r.space_id and u.day = r.day) as undone
  from public.day_results r where r.user_id in (:'moved', :'own') and r.day >= date '2026-12-19' order by 1, r.day;
select case i.owner_id when :'moved' then 'moved' else 'own' end as who_owes, i.kind, i.day, i.status, i.due_at, i.member_id = i.owner_id as own_day
  from public.miss_items i where i.space_id = :'wmt' and i.day >= date '2026-12-20' and (i.owner_id = :'moved' or i.member_id = :'moved') order by i.day, i.kind;
select case s.user_id when :'moved' then 'moved' else 'own' end as which, s.streak, s.best_streak, s.last_closed_day, s.carried_streak, s.carried_at,
       (select sum(amount) from public.xp_ledger l where l.user_id = s.user_id and l.space_id = s.space_id) as xp,
       (select sum(amount) from public.coin_ledger l where l.user_id = s.user_id and l.space_id = s.space_id) as coins
  from public.member_stats s where s.user_id in (:'moved', :'own') order by 1;
select f.day as free_day from public.free_days f where f.space_id = :'wmt' and f.day >= date '2026-12-19' order by 1;
-- Every table that points at an account, and how many rows each account has there.
select distinct x.which, c.conrelid::regclass::text as place, a.attname as col,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %s where %I = %L', c.conrelid::regclass, a.attname, x.id), false, true, '')))[1]::text::int as n
  from pg_constraint c
  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey) and (cardinality(c.conkey) = 1 or a.attname = 'user_id')
  cross join (values ('moved', :'moved'::uuid), ('own', :'own'::uuid)) x(which, id)
 where c.contype = 'f' and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass, 'public.memberships'::regclass)
   and (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %s where %I = %L', c.conrelid::regclass, a.attname, x.id), false, true, '')))[1]::text::int > 0
 order by 1, 2;
-- The names more than one account uses, capitals and outer spaces aside.
select lower(btrim(p.first_name)) as name, count(*) as accounts, count(*) filter (where exists (select 1 from public.memberships m where m.user_id = p.id and m.space_id = :'wmt' and m.status = 'active')) as active_in_wmt,
       jsonb_agg(jsonb_build_object('as', p.first_name, 'email', u.email, 'made', u.created_at::date, 'seen', u.last_sign_in_at::date) order by u.created_at) as who
  from public.profiles p join auth.users u on u.id = p.id
 where p.first_name is not null group by 1 having count(*) > 1 order by 2 desc, 1;
select count(*) as accounts, count(first_name) as with_a_name, count(distinct lower(btrim(first_name))) as different_names from public.profiles;
rollback;
