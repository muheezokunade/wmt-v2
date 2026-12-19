-- PAY-BETA-2 (#27, Reviewer 19 Dec 13:20; Muheez's date from Claude 1's PAY-BETA plan): group B's first
-- payment date. A one-off, run on production AFTER tonight's family move (00:00 Lagos, 20 Dec).
--
-- After the move, a moved member either has a paid month still running (group A: an `active`
-- subscription to the end of that month) or none at all (group B). Group B would be free for ever:
-- no reminder and no due date. This gives each of them a `trialing` subscription on WMT's monthly plan
-- that ends on 30 Dec at 23:00 Lagos, their first payment date. From then the app does what it does for
-- any trial: "Your free trial ends ..." 3 days before (the trial job), then past_due with 5 days' grace,
-- so the earliest anyone can be blocked is 4 Jan. They can pay from Membership at any time before.
--
-- Group B, exactly: WMT members (role member, active) moved from the old app (migration.id_map) with no
-- live subscription (none that is not cancelled or ended). Never touched: anyone with a paid month
-- running or any other live subscription, owners and admins (Dec-46), members who weren't moved, and
-- anyone in another Space. Safe to run twice: a member given a trial has a live subscription after.
-- Counts only: no names, emails or ids are printed.
--
-- How to run (production's SQL Editor, or psql):
--   1. Leave apply as 'no' and run the whole file. The dry run changes nothing: it ends with an error that
--      starts "DRY RUN" and gives the counts before and after.
--   2. Change apply to 'yes' and run it again. It ends with a table of counts before and after.
-- (A setting rather than psql's \set, which the SQL Editor doesn't run. A value set earlier in the same
-- session, as the staging proof does, is kept.)
select set_config('pay_beta2.apply', coalesce(nullif(current_setting('pay_beta2.apply', true), ''), 'no'), false) as apply;

-- Moved WMT members by membership state: before, after, and in the dry run's message.
create or replace function pg_temp.pb2_counts()
returns table (what text, n bigint)
language sql
stable
as $$
  with wmt as (select id from public.spaces where slug = 'wmt'),
  moved as (
    select m.user_id from public.memberships m
     where m.space_id = (select id from wmt) and m.role = 'member' and m.status = 'active'
       and exists (select 1 from migration.id_map im where im.old_table = 'users' and im.new_id = m.user_id)
  )
  select 'moved members: ' || coalesce(s.status::text, 'no subscription (group B)')
         || case when s.status = 'trialing' and s.trial_ends_at = timestamptz '2026-12-30 23:00 Africa/Lagos'
                 then ', ends 30 Dec 23:00' else '' end, count(*)
    from moved mv
    left join public.subscriptions s on s.space_id = (select id from wmt) and s.user_id = mv.user_id
                                     and s.status not in ('cancelled', 'ended')
   group by 1
  union all
  select 'moved members (all)', count(*) from moved
$$;

drop table if exists pb2_before;
create temp table pb2_before as select * from pg_temp.pb2_counts();

do $pb2$
declare
  v_apply boolean := current_setting('pay_beta2.apply') = 'yes';
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_plan public.member_plans;
  v_end timestamptz := timestamptz '2026-12-30 23:00 Africa/Lagos';
  v_n integer;
  v_report text;
begin
  if v_space is null then raise exception 'No WMT Space here. Nothing changed.'; end if;
  if private.rules_now() >= v_end then raise exception 'It is already past 30 Dec 23:00 Lagos. Nothing changed.'; end if;
  -- WMT's monthly plan: the one a new member's trial is on.
  select * into v_plan from public.member_plans
   where space_id = v_space and active and interval_months = 1 order by created_at desc limit 1;
  if v_plan.id is null or v_plan.amount_kobo = 0 then
    raise exception 'WMT has no active priced monthly plan. Nothing changed.';
  end if;

  with b as (
    insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at)
    select v_space, m.user_id, v_plan.id, 'trialing', v_end
      from public.memberships m
     where m.space_id = v_space and m.role = 'member' and m.status = 'active'
       and exists (select 1 from migration.id_map im where im.old_table = 'users' and im.new_id = m.user_id)
       and not exists (select 1 from public.subscriptions s where s.space_id = v_space and s.user_id = m.user_id
                          and s.status not in ('cancelled', 'ended'))
    returning user_id
  )
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  select v_space, null, 'subscription.trial_started', 'profiles', b.user_id,
         jsonb_build_object('reason', 'PAY-BETA-2: moved with no paid month running', 'trial_ends_at', v_end,
                            'amount_kobo', v_plan.amount_kobo)
    from b;
  get diagnostics v_n = row_count;

  if not v_apply then
    select string_agg(format('%s: %s -> %s', coalesce(bf.what, a.what), coalesce(bf.n::text, '-'), coalesce(a.n::text, '-')), E'\n'
                      order by coalesce(bf.what, a.what))
      into v_report
      from pb2_before bf full join pg_temp.pb2_counts() a on a.what = bf.what;
    raise exception E'DRY RUN, nothing changed. Trials it would start: % (plan: % kobo a month).\nBefore -> after:\n%',
      v_n, v_plan.amount_kobo, v_report;
  end if;
end
$pb2$;

-- Before and after.
select coalesce(b.what, a.what) as what, b.n as before, a.n as after
  from pb2_before b full join pg_temp.pb2_counts() a on a.what = b.what
 order by 1;
