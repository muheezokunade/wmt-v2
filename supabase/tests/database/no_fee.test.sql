-- NO-FEE (930000): a member the owner has made free pays no fee and gets no admin right. Made-up people only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(53);

create function pg_temp.u(p text) returns uuid language sql as $$ select ('87000000-0000-4000-8000-0000000000' || p)::uuid $$;
create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.as_postgres() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;
create function pg_temp.refused(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  return sqlstate in ('42501', 'P0001') and sqlerrm ~ '(not_allowed|owner_required|admin|forbidden|not_admin|permission)';
end $$;

select set_config('wmt.test_now', '2027-03-10 09:00+00', true);
-- The owner (01), an admin (02); members: free with paid time ahead (11), blocked for an unpaid fee (12), never subscribed
-- (13), one who pays (14), one with a renewal claim on its way (15), one made admin then member again (16), one who leaves (17).
insert into auth.users (id, email) select pg_temp.u(x), 'nf-' || x || '@example.test' from unnest(array['01','02','11','12','13','14','15','16','17','18','19','20']) x;
update public.profiles set first_name = 'Made-up ' || right(id::text, 2), time_zone = 'Africa/Lagos'
 where id in (select pg_temp.u(x) from unnest(array['01','02','11','12','13','14','15','16','17','18','19','20']) x);
insert into public.spaces (id, slug, name) values ('87000000-0000-4000-8000-0000000000a0', 'nf-space', 'Made-up group');
insert into public.space_settings (space_id) values ('87000000-0000-4000-8000-0000000000a0');
insert into public.memberships (space_id, user_id, role)
select '87000000-0000-4000-8000-0000000000a0', pg_temp.u(x),
       (case x when '01' then 'owner' when '02' then 'admin' else 'member' end)::public.space_role
  from unnest(array['01','02','11','12','13','14','15','16','17','18','19','20']) x;
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days)
values ('87000000-0000-4000-8000-0000000000b1', '87000000-0000-4000-8000-0000000000a0', 'Monthly', 500000, 10);
insert into public.subscriptions (id, space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at, grace_ends_at) values
  ('87000000-0000-4000-8000-0000000000c1', '87000000-0000-4000-8000-0000000000a0', pg_temp.u('11'), '87000000-0000-4000-8000-0000000000b1',
   'active', '2027-02-20 10:00+00', '2027-03-20 10:00+00', '2027-03-20 10:00+00', null),
  ('87000000-0000-4000-8000-0000000000c2', '87000000-0000-4000-8000-0000000000a0', pg_temp.u('12'), '87000000-0000-4000-8000-0000000000b1',
   'blocked', '2027-01-25 10:00+00', '2027-02-25 10:00+00', null, '2027-03-02 10:00+00'),
  ('87000000-0000-4000-8000-0000000000c4', '87000000-0000-4000-8000-0000000000a0', pg_temp.u('14'), '87000000-0000-4000-8000-0000000000b1',
   'active', '2027-02-10 09:00+00', '2027-03-10 09:00+00', '2027-03-10 08:00+00', null),
  ('87000000-0000-4000-8000-0000000000c5', '87000000-0000-4000-8000-0000000000a0', pg_temp.u('15'), '87000000-0000-4000-8000-0000000000b1',
   'active', '2027-02-10 09:00+00', '2027-03-10 09:00+00', '2027-03-10 08:00+00', null),
  -- 18 in the 5 days' grace, 19 with the membership paused.
  ('87000000-0000-4000-8000-0000000000c8', '87000000-0000-4000-8000-0000000000a0', pg_temp.u('18'), '87000000-0000-4000-8000-0000000000b1',
   'past_due', '2027-02-08 10:00+00', '2027-03-08 10:00+00', null, '2027-03-13 10:00+00'),
  ('87000000-0000-4000-8000-0000000000c9', '87000000-0000-4000-8000-0000000000a0', pg_temp.u('19'), '87000000-0000-4000-8000-0000000000b1',
   'paused', '2027-02-01 10:00+00', '2027-03-01 10:00+00', null, null);
insert into public.invoices (space_id, user_id, subscription_id, kind, amount_kobo, status, due_at)
values ('87000000-0000-4000-8000-0000000000a0', pg_temp.u('12'), '87000000-0000-4000-8000-0000000000c2', 'membership', 500000, 'open', '2027-02-25 10:00+00');
insert into public.extension_requests (space_id, user_id, kind, subscription_id, reason, deadline)
values ('87000000-0000-4000-8000-0000000000a0', pg_temp.u('11'), 'renewal', '87000000-0000-4000-8000-0000000000c1', 'A made-up reason.', '2027-03-20 10:00+00');
insert into public.events (key, space_id, title, starts_at, ends_at)
values ('nf-event', '87000000-0000-4000-8000-0000000000a0', 'Made-up event', '2027-03-20 19:00+00', '2027-03-20 21:00+00');
-- 20 started a transfer two hours ago (past the hour a checkout holds); it is confirmed after the fee is taken off.
insert into public.payments (space_id, user_id, reference, amount_kobo, kind, status, created_at, paystack_id)
values ('87000000-0000-4000-8000-0000000000a0', pg_temp.u('20'), 'wmt_nf_transfer_made_up', 500000, 'membership', 'pending', '2027-03-10 07:00+00', 870020);
-- 15's renewal was claimed a minute ago: a payment on its way.
insert into public.payments (space_id, user_id, reference, amount_kobo, kind, status, created_at)
values ('87000000-0000-4000-8000-0000000000a0', pg_temp.u('15'), 'wmt_r_nf_made_up', 500000, 'membership', 'pending', '2027-03-10 08:59+00');

-- 1. Only the owner sets it.
select pg_temp.as_user(pg_temp.u('02'));
select ok(pg_temp.refused($$ select public.set_fee_free('87000000-0000-4000-8000-0000000000a0', pg_temp.u('11'), true, 'A made-up reason') $$), 'an admin is refused');
select ok(pg_temp.refused($$ select public.fee_free_detail('87000000-0000-4000-8000-0000000000a0', pg_temp.u('11')) $$), 'an admin can''t read the detail');
select pg_temp.as_user(pg_temp.u('14'));
select ok(pg_temp.refused($$ select public.set_fee_free('87000000-0000-4000-8000-0000000000a0', pg_temp.u('14'), true, 'Myself, made up') $$), 'a member is refused, even for herself');
select pg_temp.as_user(pg_temp.u('01'));
select throws_ok($$ select public.set_fee_free('87000000-0000-4000-8000-0000000000a0', pg_temp.u('11'), true, 'no') $$, '22023', 'reason_needed', 'a reason is needed');
select throws_ok($$ select public.set_fee_free('87000000-0000-4000-8000-0000000000a0', pg_temp.u('02'), true, 'A made-up reason') $$, 'P0001', 'staff', 'an admin already has no fee');

-- 2. Before: the owner reads what it does.
select is((public.fee_free_detail('87000000-0000-4000-8000-0000000000a0', pg_temp.u('11')) ->> 'paid_until'), '2027-03-19', 'the sheet says paid up to 19 Mar');
select is((public.fee_free_detail('87000000-0000-4000-8000-0000000000a0', pg_temp.u('11')) ->> 'open_request')::boolean, true, 'and that a request for more time is open');
select is((public.fee_free_detail('87000000-0000-4000-8000-0000000000a0', pg_temp.u('12')) ->> 'fee_block')::boolean, true, 'and that 12 is blocked for the fee');
select is((public.fee_free_detail('87000000-0000-4000-8000-0000000000a0', pg_temp.u('18')) ->> 'fee_block')::boolean, false,
  'in the 5 days'' grace she can still tick: no "ticking starts again" for her');

select lives_ok($$ select public.set_fee_free('87000000-0000-4000-8000-0000000000a0', pg_temp.u('11'), true, 'Helps run the classes (made up)') $$, 'the owner sets it');
select lives_ok($$ select public.set_fee_free('87000000-0000-4000-8000-0000000000a0', pg_temp.u('12'), true, 'Made-up reason two') $$, 'and for the blocked member');
select lives_ok($$ select public.set_fee_free('87000000-0000-4000-8000-0000000000a0', pg_temp.u('13'), true, 'Made-up reason three') $$, 'and for one never subscribed');
select public.set_fee_free('87000000-0000-4000-8000-0000000000a0', pg_temp.u('18'), true, 'Made-up reason eight');
select public.set_fee_free('87000000-0000-4000-8000-0000000000a0', pg_temp.u('19'), true, 'Made-up reason nine');
select throws_ok($$ select public.set_fee_free('87000000-0000-4000-8000-0000000000a0', pg_temp.u('15'), true, 'Made-up reason five') $$, 'P0001', 'renewal_pending',
  'never while a card renewal is on its way (its own words: later today)');
select lives_ok($$ select public.set_fee_free('87000000-0000-4000-8000-0000000000a0', pg_temp.u('20'), true, 'Made-up reason twenty') $$,
  'a transfer started two hours ago doesn''t hold it up');
select pg_temp.as_postgres();

-- 4. The transfer is confirmed after the fee was taken off, by the real path.
select is(public.apply_payment_success('wmt_nf_transfer_made_up', jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN',
  'id', 870020, 'paid_at', '2027-03-10 09:00+00', 'channel', 'bank_transfer')), 'applied', 'a late transfer is recorded as paid, with nothing failing');
select is((select count(*)::int from public.subscriptions where user_id = pg_temp.u('20')), 0, 'it starts no membership');
select is((select count(*)::int from public.audit_log where action = 'payment.after_cancel'
            and target_id = (select id from public.payments where reference = 'wmt_nf_transfer_made_up')), 1, 'it is flagged for a refund by hand');
select pg_temp.as_user(pg_temp.u('01'));
select is((select (x ->> 'after_cancel') || '/' || (x ->> 'refundable') from jsonb_array_elements(public.admin_payment_overview('87000000-0000-4000-8000-0000000000a0') -> 'payments') x
            where x ->> 'reference' = 'wmt_nf_transfer_made_up'), 'true/true', 'the owner sees it flagged, and can refund it');
select pg_temp.as_postgres();
select is((select status::text from public.subscriptions where id = '87000000-0000-4000-8000-0000000000c1'), 'ended', 'the running membership ends');
select is((select next_charge_at from public.subscriptions where id = '87000000-0000-4000-8000-0000000000c1'), null, 'and is never charged again');
select is((select count(*)::int from public.refunds r join public.payments p on p.id = r.payment_id where p.user_id = pg_temp.u('11')), 0, 'no refund by itself');
select is((select status from public.extension_requests where user_id = pg_temp.u('11')), 'closed', 'the request for more time closes');
select is((select status from public.invoices where user_id = pg_temp.u('12')), 'void', 'the unpaid fee is voided');
select is((select count(*)::int from private.overdue_items('87000000-0000-4000-8000-0000000000a0', pg_temp.u('12'), private.rules_now())), 0,
  'the fee block lifts at once');
select is((select array_agg(status::text order by user_id) from public.subscriptions where user_id in (pg_temp.u('18'), pg_temp.u('19'))), array['ended', 'ended'],
  'in the grace, or paused: it ends too, with nothing to pay');
select is((select count(*)::int from private.overdue_items('87000000-0000-4000-8000-0000000000a0', pg_temp.u('18'), '2027-03-14 10:00+00')), 0,
  'and the grace never turns into a block');
select throws_ok($$ select public.begin_membership_payment('87000000-0000-4000-8000-0000000000a0', pg_temp.u('11'), 'nf-11@example.test') $$,
  'P0001', 'exempt', 'the checkout answers exempt');
select is((select count(*)::int from public.audit_log where action = 'membership.no_fee_set' and details = '{}'::jsonb and space_id = '87000000-0000-4000-8000-0000000000a0'), 6, 'audited, without the reason');

-- 3. A first tick doesn't start a trial for someone never subscribed, and the free days line is gone.
select is(private.newcomer_free_until('87000000-0000-4000-8000-0000000000a0', pg_temp.u('13')), null, 'no free-days line');
insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at)
values ('87000000-0000-4000-8000-0000000000a0', pg_temp.u('13'), '87000000-0000-4000-8000-0000000000b1', 'trialing', '2027-03-20 22:00+00');
select is((select count(*)::int from public.subscriptions where user_id = pg_temp.u('13')), 0, 'no path can start a trial for her');
-- The move of 27 December runs again: it can't give her a paid month (an active subscription) back either.
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
values ('87000000-0000-4000-8000-0000000000a0', pg_temp.u('11'), '87000000-0000-4000-8000-0000000000b1', 'active', '2027-03-01', '2027-04-01', '2027-04-01');
select is((select count(*)::int from public.subscriptions where user_id = pg_temp.u('11') and status = 'active'), 0, 'nor give her a fee back (the move)');
update public.subscriptions set status = 'active', next_charge_at = '2027-04-01' where id = '87000000-0000-4000-8000-0000000000c1';
select is((select status::text from public.subscriptions where id = '87000000-0000-4000-8000-0000000000c1'), 'ended', 'an ended one stays ended (a late payment)');
select is((select count(*)::int from public.claim_renewals(50) where subscription_id = '87000000-0000-4000-8000-0000000000c1'), 0, 'never claimed for renewal');

-- 4. No new right anywhere: one function from each admin group refuses her.
select pg_temp.as_user(pg_temp.u('11'));
select ok(pg_temp.refused($$ select public.admin_members('87000000-0000-4000-8000-0000000000a0') $$), 'members: refused');
select ok(pg_temp.refused($$ select public.create_family('87000000-0000-4000-8000-0000000000a0', 'Made-up family') $$), 'families: refused');
select ok(pg_temp.refused($$ select public.admin_payment_overview('87000000-0000-4000-8000-0000000000a0') $$), 'payments: refused');
select ok(pg_temp.refused($$ select public.add_free_day('87000000-0000-4000-8000-0000000000a0', '2027-04-01', 'Made up') $$), 'free days: refused');
select is(jsonb_array_length(public.admin_events()), 0, 'events: none of the group''s events for her');
select ok(pg_temp.refused($$ select public.admin_season_signups('87000000-0000-4000-8000-0000000000a0') $$), 'sign-ups: refused');
select ok(pg_temp.refused($$ select public.save_member_plans('87000000-0000-4000-8000-0000000000a0', '[]'::jsonb) $$), 'settings: refused');
select ok(pg_temp.refused($$ select public.set_member_role('87000000-0000-4000-8000-0000000000a0', pg_temp.u('14'), 'admin') $$), 'roles: refused');
-- Her own page says why.
select is(public.my_fee_status('87000000-0000-4000-8000-0000000000a0') ->> 'why', 'no_fee', 'her Membership page: no fee, set by the owner');
select pg_temp.as_postgres();

-- 5. Made an admin, then a member again: still no fee. Taken out of the group: it ends.
insert into private.fee_free (space_id, user_id, since, reason) values ('87000000-0000-4000-8000-0000000000a0', pg_temp.u('16'), now(), 'Made up');
update public.memberships set role = 'admin' where user_id = pg_temp.u('16');
update public.memberships set role = 'member' where user_id = pg_temp.u('16');
select ok(private.pays_no_fee('87000000-0000-4000-8000-0000000000a0', pg_temp.u('16')), 'admin and back to member: still no fee');
insert into private.fee_free (space_id, user_id, since, reason) values ('87000000-0000-4000-8000-0000000000a0', pg_temp.u('17'), now(), 'Made up');
update public.memberships set status = 'removed' where user_id = pg_temp.u('17');
select ok(not exists (select 1 from private.fee_free where user_id = pg_temp.u('17')), 'taken out: the row ends');
update public.memberships set status = 'active' where user_id = pg_temp.u('17');
select ok(not private.pays_no_fee('87000000-0000-4000-8000-0000000000a0', pg_temp.u('17')), 'coming back later means the fee');

-- 6. Undoing it: the date and the amount first, then the fee from that day with 5 days to pay, nothing charged at once.
select pg_temp.as_user(pg_temp.u('01'));
select is((public.fee_free_detail('87000000-0000-4000-8000-0000000000a0', pg_temp.u('13')) ->> 'starts_on'), '2027-03-10', 'undo: starts today');
select is((public.fee_free_detail('87000000-0000-4000-8000-0000000000a0', pg_temp.u('13')) ->> 'amount_kobo')::int, 500000, 'undo: the amount');
select is((public.fee_free_detail('87000000-0000-4000-8000-0000000000a0', pg_temp.u('13')) ->> 'grace_until'), '2027-03-15', 'undo: 5 days to pay');
select lives_ok($$ select public.set_fee_free('87000000-0000-4000-8000-0000000000a0', pg_temp.u('13'), false) $$, 'the owner undoes it');
select pg_temp.as_postgres();
select is((select status::text from public.subscriptions where user_id = pg_temp.u('13')), 'past_due', 'the fee is due from today');
select is((select count(*)::int from public.payments where user_id = pg_temp.u('13')), 0, 'nothing charged at once');
select is((select count(*)::int from private.overdue_items('87000000-0000-4000-8000-0000000000a0', pg_temp.u('13'), private.rules_now())), 0,
  'no block during the 5 days');
select is((select count(*)::int from public.audit_log where action = 'membership.no_fee_ended' and target_id = pg_temp.u('13')), 1, 'audited');

select * from finish();
rollback;
