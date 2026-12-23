-- SPACES-EXIT: leaving a group. Own rows only (1ea-*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(40);

insert into auth.users (id, email) select ('1ea00000-0000-4000-8000-0000000000e' || n)::uuid, '1ea-' || n || '@example.test' from generate_series(1, 6) n;
update public.profiles set first_name = 'Synth' || right(id::text, 1), time_zone = 'Africa/Lagos', adult_confirmed_at = now() where id::text like '1ea00000-%';
create function pg_temp.u(n int) returns uuid language sql as $$ select ('1ea00000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.sp(n int default 1) returns uuid language sql as $$ select ('1ea00000-0000-4000-8000-0000000000a' || n)::uuid $$;
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claims', case when n = 0 then '{}' else json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', 'aal2')::text end, true) $$;
create function pg_temp.at(t text) returns void language sql as $$ select set_config('wmt.test_now', t, true) $$;
create function pg_temp.status(n int, sp int default 1) returns text language sql as $$ select status from public.memberships where space_id = pg_temp.sp(sp) and user_id = pg_temp.u(n) $$;
select pg_temp.at('2027-03-01 11:00:00+00');
insert into public.spaces (id, slug, name, created_by) values (pg_temp.sp(1), '1ea-one', 'Sample Circle', pg_temp.u(1)), (pg_temp.sp(2), '1ea-two', 'Second Circle', pg_temp.u(1));
insert into public.space_settings (space_id) values (pg_temp.sp(1)), (pg_temp.sp(2));
-- e1 owns both. e2 and e3 are a buddy pair in one family with e4; e4 is in this group only; e5 moderates; e6 is a stranger.
insert into public.memberships (space_id, user_id, role, created_at) select pg_temp.sp(1), pg_temp.u(n), (case n when 1 then 'owner' when 5 then 'moderator' else 'member' end)::public.space_role, '2027-02-01' from generate_series(1, 5) n;
insert into public.memberships (space_id, user_id, role, created_at) select pg_temp.sp(2), pg_temp.u(n), (case n when 1 then 'owner' else 'member' end)::public.space_role, '2027-02-01' from unnest(array[1, 2, 3, 5]) n;
insert into public.buddy_families (id, space_id, name) values ('1ea00000-0000-4000-8000-0000000000f1', pg_temp.sp(1), 'Sabr');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) select pg_temp.sp(1), '1ea00000-0000-4000-8000-0000000000f1', pg_temp.u(n), '2027-02-01' from unnest(array[2, 3, 4]) n;
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, started_on) values (pg_temp.sp(1), '1ea00000-0000-4000-8000-0000000000f1', pg_temp.u(2), pg_temp.u(3), '2027-02-01');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values ('1ea00000-0000-4000-8000-0000000000c2', pg_temp.sp(1), pg_temp.u(2), '2027-03-01', 'faith', 'Synthetic goal', 30, 'days');

-- Who can't.
select is(has_function_privilege('anon', 'public.leave_space(uuid, timestamptz)', 'execute'), false, 'signed out, there is no leaving');
select pg_temp.act_as(6);
select throws_ok($$ select public.leaving_space(pg_temp.sp()) $$, '42501', 'not_allowed', 'a stranger isn''t told anything');
select throws_ok($$ select public.leave_space(pg_temp.sp(), null) $$, '42501', 'not_allowed', 'and can''t leave');
select pg_temp.act_as(1);
select is(public.leaving_space(pg_temp.sp()) ->> 'why', 'owner', 'the owner is told they run it');
select throws_ok($$ select public.leave_space(pg_temp.sp(), null) $$, 'P0001', 'owner', 'and can''t leave it');
select pg_temp.act_as(4);
select is(public.leaving_space(pg_temp.sp()) ->> 'why', 'only_group', 'nobody leaves their only group');
select throws_ok($$ select public.leave_space(pg_temp.sp(), null) $$, 'P0001', 'only_group', 'even by asking directly');
insert into public.memberships (space_id, user_id) values (pg_temp.sp(2), pg_temp.u(4));
update public.spaces set status = 'suspended' where id = pg_temp.sp(2);
select is(public.leaving_space(pg_temp.sp()) ->> 'why', 'only_group', 'a paused group doesn''t count as another one');
update public.spaces set status = 'active' where id = pg_temp.sp(2);

-- A free group: out at once, with everything kept.
select pg_temp.act_as(2);
select is(public.leaving_space(pg_temp.sp()), '{"why": null, "until": null}'::jsonb, 'free: they''d be out at once');
select throws_ok($$ select public.leave_space(pg_temp.sp(), '2027-04-01') $$, 'P0001', 'date_changed', 'only on the date they were shown');
select lives_ok($$ select public.leave_space(pg_temp.sp(), null) $$, 'they leave');
select is(pg_temp.status(2), 'left', 'and are out');
select is(pg_temp.status(2, 2), 'active', 'of this group only');
select is((select count(*)::int from public.goals where owner_id = pg_temp.u(2) and space_id = pg_temp.sp()), 1, 'their goals are kept');
select is((select left_on from public.buddy_family_members where user_id = pg_temp.u(2)), '2027-03-02'::date, 'their family place ends tomorrow, as when an admin does it');
select is((select ended_on from public.buddy_pairs where space_id = pg_temp.sp()), '2027-03-02'::date, 'and so does the pair');
select is((select string_agg(right(user_id::text, 1) || ' ' || title || ': ' || body, ',' order by user_id) from public.notifications where space_id = pg_temp.sp()),
  '3 Synth2 has left your family: They’ve left Sample Circle.,4 Synth2 has left your family: They’ve left Sample Circle.', 'the family there is told, and nobody else');
select is((select count(*)::int from public.audit_log where space_id = pg_temp.sp() and action = 'membership.leave' and actor_id = pg_temp.u(2)), 1, 'it''s in the audit log');
select throws_ok($$ select public.leave_space(pg_temp.sp(), null) $$, '42501', 'not_allowed', 'they can''t leave twice');
insert into public.invites (space_id, code, role) values (pg_temp.sp(), '1ea-code', 'member');
select lives_ok($$ select public.join_space('1ea-code') $$, 'an invite brings them back');
select is(pg_temp.status(2) || ' ' || (select count(*) from public.goals where owner_id = pg_temp.u(2) and space_id = pg_temp.sp()), 'active 1', 'to what they had');

-- A paid group: they stay to the end of what they paid for, with no charge.
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days) values ('1ea00000-0000-4000-8000-0000000000d1', pg_temp.sp(), 'Monthly', 300000, 7);
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at) values
  (pg_temp.sp(), pg_temp.u(3), '1ea00000-0000-4000-8000-0000000000d1', 'active', '2027-02-20 09:00+00', '2027-03-20 09:00+00', '2027-03-20 09:00+00'),
  (pg_temp.sp(), pg_temp.u(5), '1ea00000-0000-4000-8000-0000000000d1', 'past_due', '2027-01-20 09:00+00', '2027-02-20 09:00+00', '2027-02-20 09:00+00');
select pg_temp.act_as(3);
select is((public.leaving_space(pg_temp.sp()) ->> 'until')::timestamptz, '2027-03-20 09:00+00'::timestamptz, 'paid: they''re shown the day it runs out');
insert into public.payments (id, space_id, user_id, kind, reference, amount_kobo, currency, status, created_at) values ('1ea00000-0000-4000-8000-0000000000b1', pg_temp.sp(), pg_temp.u(3), 'membership', '1ea-pending', 300000, 'NGN', 'pending', '2027-03-01 10:45+00');
select throws_ok($$ select public.leave_space(pg_temp.sp(), '2027-03-20 09:00+00') $$, 'P0001', 'payment_in_progress', 'not while a payment is on its way');
update public.payments set status = 'abandoned' where id = '1ea00000-0000-4000-8000-0000000000b1';
select lives_ok($$ select public.leave_space(pg_temp.sp(), '2027-03-20 09:00+00') $$, 'they leave');
select is(pg_temp.status(3), 'active', 'and stay until then');
select is((select amount_kobo || ' ' || voice_notes from public.membership_exits where user_id = pg_temp.u(3)), '0 0', 'with nothing owed for leaving early');
select is((select status || ' ' || coalesce(next_charge_at::text, 'none') from public.subscriptions where user_id = pg_temp.u(3)), 'cancelled none', 'and no card is charged again');
select is(public.leaving_space(pg_temp.sp()) ->> 'why', 'already', 'asked again, the date stands');
select is(public.leaving_space(pg_temp.sp()) ->> 'trial', 'false', 'and it says this was a paid month, not a free trial');
-- On their way out of this one, their other group can't be left too: on the 20th they'd be in none.
select is(public.leaving_space(pg_temp.sp(2)) ->> 'why', 'leaving_other', 'they can''t leave their last other group as well');
select throws_ok($$ select public.leave_space(pg_temp.sp(2), null) $$, 'P0001', 'leaving_other', 'nor by asking directly');
insert into public.spaces (id, slug, name, created_by) values (pg_temp.sp(3), '1ea-three', 'Third Circle', pg_temp.u(1));
insert into public.memberships (space_id, user_id) values (pg_temp.sp(3), pg_temp.u(3));
select is(public.leaving_space(pg_temp.sp(2)) ->> 'why', null, 'with a third group to stay in, they can');
delete from public.memberships where space_id = pg_temp.sp(3);
select pg_temp.act_as(0), pg_temp.at('2027-03-19 09:00+00');
select private.end_cancelled_memberships();
select is(pg_temp.status(3), 'active', 'the day before, still in');
select pg_temp.at('2027-03-20 09:30+00');
select private.end_cancelled_memberships();
select is(pg_temp.status(3), 'left', 'then out');
select is((select count(*)::int from public.notifications where space_id = pg_temp.sp() and title = 'Synth3 has left your family'), 1, 'and the family is told that day');
select pg_temp.act_as(3);
select is(public.leaving_space(pg_temp.sp(2)) ->> 'why', 'only_group', 'once out, the other is their only group');

-- Paid time already over: out at once, whatever their role.
select pg_temp.act_as(5);
select lives_ok($$ select public.leave_space(pg_temp.sp(), null) $$, 'a moderator whose paid time is over leaves');
select is(pg_temp.status(5) || ' ' || (select status from public.subscriptions where user_id = pg_temp.u(5)), 'left ended', 'at once');

-- WMT itself.
insert into public.memberships (space_id, user_id) select id, pg_temp.u(5) from public.spaces where slug = 'wmt';
insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at)
  select p.space_id, pg_temp.u(5), p.id, 'trialing', '2027-04-01' from public.member_plans p join public.spaces s on s.id = p.space_id and s.slug = 'wmt'
   where p.active and not exists (select 1 from public.subscriptions x where x.space_id = p.space_id and x.user_id = pg_temp.u(5)) order by p.created_at limit 1;
select is(public.leaving_space((select id from public.spaces where slug = 'wmt')) ->> 'why', 'cancel_first', 'a WMT membership is cancelled from Membership, as the Terms say');
select throws_ok($$ select public.leave_space((select id from public.spaces where slug = 'wmt'), null) $$, 'P0001', 'cancel_first', 'and not from here');

select * from finish();
rollback;
