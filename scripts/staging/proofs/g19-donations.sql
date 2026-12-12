-- G-19 (Builder (Claude 3), #27, 12 Dec): gives a STAGING synthetic fixture missed-day donations
-- proved today, earlier this month and in an earlier month, plus one personal gift in the Money
-- tracker and one unpaid donation, then reads Grow → Money → "Donated for missed days" the way the
-- app does (my_missed_donations, signed in as the member) before and after. Tracker Done when:
-- confirmed missed-day donations only, by proof date; the personal gift and the unpaid one don't count.
-- For @example.test fixtures only: the rows are real obligations on that member. Audited.
--   psql -v first_name=<who> -f ...
\set ON_ERROR_STOP on
begin;
\ir pick-member.sql
select email ~ '@example\.test$' as is_fixture from target \gset
\if :is_fixture
\else
  do $$ begin raise exception 'Only synthetic @example.test fixtures get proof donations. Make one with d11-new-member.'; end $$;
\endif
select coalesce((select module_money from public.space_settings s where s.space_id = t.space_id), false) as money_on,
       private.member_time_zone(t.space_id, t.user_id) as tz, t.user_id as uid, t.space_id as sid
  from target t \gset
\if :money_on
\else
  do $$ begin raise exception 'Money is switched off for this Space, so Grow → Money shows no donations.'; end $$;
\endif
commit;

-- Before: what the member's Donated for missed days shows, read as them. One transaction, so the
-- role and the claims hold on the transaction pooler too.
begin;
select set_config('request.jwt.claims', json_build_object('sub', :'uid', 'role', 'authenticated')::text, true) is not null as claims_set \gset
set local role authenticated;
select d->'periods'->'today'->>'amount' as b_today, d->'periods'->'month'->>'amount' as b_month,
       d->'periods'->'all'->>'amount' as b_all
  from (select public.my_missed_donations(:'sid') as d) x \gset
rollback;

begin;
-- Free missed days: no donation yet, two or more days ago, so each is before its proof date.
create temp table free_days on commit drop as
select d::date as day, row_number() over (order by d desc) as n
  from generate_series((now() at time zone :'tz')::date - 2, (now() at time zone :'tz')::date - 400, interval '-1 day') d
 where not exists (select 1 from public.miss_items i
                    where i.space_id = :'sid' and i.member_id = :'uid' and i.day = d::date and i.kind = 'donation');

-- Proof times on the member's clock. A confirmed donation is due a day after its proof, so it was
-- never overdue; the unpaid one is due in two days, so it doesn't block their ticking tonight.
create temp table placed on commit drop as
with clock as (
  select (now() at time zone :'tz')::date as today, date_trunc('month', now() at time zone :'tz')::date as month_start
), slots(label, amount_kobo, proof_at, slot) as (
  select 'unpaid', 300000::bigint, null::timestamptz, 1 from clock
  union all
  select 'today', 100000, now() - interval '1 minute', 2 from clock
  union all
  -- Earlier this month: yesterday at noon (on the 1st there is no earlier day this month).
  select 'this month', 250000, ((c.today - 1) + time '12:00') at time zone :'tz', 3 from clock c where c.today > c.month_start
  union all
  select 'earlier month', 500000, ((c.month_start - 10) + time '12:00') at time zone :'tz', 4 from clock c
)
select s.label, s.amount_kobo, s.proof_at,
       case when s.slot < 4 then (select f.day from free_days f where f.n = s.slot)
            else (select f.day from free_days f, clock c where f.n > 3 and f.day < c.month_start - 10 order by f.day desc limit 1)
       end as day
  from slots s;
do $$ begin
  if exists (select 1 from placed where day is null) then raise exception 'No free missed day left for a proof donation.'; end if;
end $$;

create temp table made on commit drop as
with ins as (
  insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, amount_kobo, status, submitted_at, confirmed_at)
  select :'sid', :'uid', :'uid', p.day, 'donation', coalesce(p.proof_at + interval '1 day', now() + interval '2 days'),
         p.amount_kobo, case when p.proof_at is null then 'open' else 'confirmed' end::public.miss_item_status,
         p.proof_at, p.proof_at
    from placed p
  returning id, day
)
select ins.id, p.label, p.amount_kobo, p.day, p.proof_at from ins join placed p using (day);

-- A personal gift in the Money tracker today: Charity, but not for a missed day.
insert into public.money_entries (id, space_id, user_id, kind, amount_kobo, category, note, entry_on)
values (gen_random_uuid(), :'sid', :'uid', 'spent', 700000, 'Charity', 'Staging proof · personal gift (G-19)',
        (now() at time zone :'tz')::date)
returning id as gift_id \gset

insert into public.audit_log (space_id, actor_id, action, target_table, details)
select :'sid', null, 'staging_proofs.g19_donations', 'miss_items',
       jsonb_build_object('by', 'staging-proofs', 'staging_only', true, 'member', :'uid',
         'miss_items', (select jsonb_agg(id) from made), 'money_entry', :'gift_id');

\echo 'Added for this member (missed day, amount, proof date on their clock):'
select label, day as missed_day, '₦' || to_char(amount_kobo / 100, 'FM999,999,990') as amount,
       coalesce(to_char(proof_at at time zone :'tz', 'YYYY-MM-DD'), 'not paid, due in 2 days') as proof_date
  from made order by proof_at desc nulls first;
\echo 'Also a ₦7,000 personal gift (Money tracker, Charity, today), which must not be counted.'

-- What each total should rise by: confirmed donations only, by proof date.
select coalesce(sum(amount_kobo) filter (where (proof_at at time zone :'tz')::date = (now() at time zone :'tz')::date), 0) as e_today,
       coalesce(sum(amount_kobo) filter (where (proof_at at time zone :'tz')::date >= date_trunc('month', now() at time zone :'tz')::date), 0) as e_month,
       coalesce(sum(amount_kobo) filter (where proof_at is not null), 0) as e_all
  from made \gset
commit;

-- After, read as the member again.
begin;
select set_config('request.jwt.claims', json_build_object('sub', :'uid', 'role', 'authenticated')::text, true) is not null as claims_set \gset
set local role authenticated;
select d->'periods'->'today'->>'amount' as a_today, d->'periods'->'month'->>'amount' as a_month,
       d->'periods'->'all'->>'amount' as a_all, d->'unpaid' is not null as has_unpaid
  from (select public.my_missed_donations(:'sid') as d) x \gset
rollback;

\echo 'Donated for missed days, as the app reads it:'
select period, '₦' || to_char(b / 100, 'FM999,999,990') as before, '₦' || to_char(a / 100, 'FM999,999,990') as shows_now,
       '₦' || to_char(e / 100, 'FM999,999,990') as expected_rise, a - b = e as ok
  from (values ('Today', :'b_today'::bigint, :'a_today'::bigint, :'e_today'::bigint, 1),
               ('This month', :'b_month'::bigint, :'a_month'::bigint, :'e_month'::bigint, 2),
               ('All time', :'b_all'::bigint, :'a_all'::bigint, :'e_all'::bigint, 3)) t(period, b, a, e, o)
 order by o;
select :'a_today'::bigint - :'b_today'::bigint = :'e_today'::bigint
   and :'a_month'::bigint - :'b_month'::bigint = :'e_month'::bigint
   and :'a_all'::bigint - :'b_all'::bigint = :'e_all'::bigint and :'has_unpaid'::boolean as all_ok,
       format('SHOWS: Today ₦%s · This month ₦%s · All time ₦%s',
         to_char(:'a_today'::bigint / 100, 'FM999,999,990'), to_char(:'a_month'::bigint / 100, 'FM999,999,990'),
         to_char(:'a_all'::bigint / 100, 'FM999,999,990')) as shows \gset
\if :all_ok
  \echo 'MATCH: the totals rose by the confirmed donations only; the personal gift and the unpaid one are not counted.'
  \echo :shows
\else
  \echo 'MISMATCH: the totals did not rise by exactly the confirmed donations, or the unpaid one is missing (see above).'
  do $$ begin raise exception 'G-19 totals mismatch'; end $$;
\endif
