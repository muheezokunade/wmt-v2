-- OWNER-ONLY (800000): money, contact details and setup are the owner's. An admin is refused every table, function and file
-- on the "No" side, and still has what is theirs; the owner keeps everything. Made-up people only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(50);

create function pg_temp.u(p text) returns uuid language sql as $$ select ('80000000-0000-4000-8000-0000000000' || p)::uuid $$;
create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.seen(p_sql text) returns integer language plpgsql as $$
declare n integer;
begin
  execute 'select count(*) from (' || p_sql || ') x' into n;
  return n;
end $$;

-- The owner (01), an admin (02), a moderator (03) and a member (11) in a made-up group; another admin (04) for the limit.
insert into auth.users (id, email) select pg_temp.u(x), 'oo-' || x || '@example.test' from unnest(array['01','02','03','04','11']) x;
update public.profiles set first_name = 'Made-up' where id in (select pg_temp.u(x) from unnest(array['01','02','03','04','11']) x);
insert into public.spaces (id, slug, name) values ('80000000-0000-4000-8000-0000000000a0', 'oo-space', 'Made-up group');
insert into public.space_settings (space_id) values ('80000000-0000-4000-8000-0000000000a0');
insert into public.memberships (space_id, user_id, role)
select '80000000-0000-4000-8000-0000000000a0', pg_temp.u(x),
       (case x when '01' then 'owner' when '02' then 'admin' when '04' then 'admin' when '03' then 'moderator' else 'member' end)::public.space_role
  from unnest(array['01','02','03','04','11']) x;

-- The member's money, contact and setup rows.
insert into public.member_plans (id, space_id, name, amount_kobo) values ('80000000-0000-4000-8000-0000000000b1', '80000000-0000-4000-8000-0000000000a0', 'Made-up plan', 500000);
insert into public.subscriptions (id, space_id, user_id, plan_id, status, current_period_end)
values ('80000000-0000-4000-8000-0000000000b2', '80000000-0000-4000-8000-0000000000a0', pg_temp.u('11'), '80000000-0000-4000-8000-0000000000b1', 'active', now() + interval '20 days');
insert into public.payments (id, space_id, user_id, reference, amount_kobo, kind, status)
values ('80000000-0000-4000-8000-0000000000b3', '80000000-0000-4000-8000-0000000000a0', pg_temp.u('11'), 'oo_made_up', 500000, 'membership', 'pending');
insert into public.invoices (space_id, user_id, amount_kobo) values ('80000000-0000-4000-8000-0000000000a0', pg_temp.u('11'), 500000);
insert into public.refunds (space_id, payment_id, amount_kobo) values ('80000000-0000-4000-8000-0000000000a0', '80000000-0000-4000-8000-0000000000b3', 500000);
insert into public.billing_customers (id, space_id, user_id, email) values ('80000000-0000-4000-8000-0000000000b4', '80000000-0000-4000-8000-0000000000a0', pg_temp.u('11'), 'oo-11@example.test');
insert into public.payment_methods (space_id, customer_id, authorization_code) values ('80000000-0000-4000-8000-0000000000a0', '80000000-0000-4000-8000-0000000000b4', 'AUTH_made_up');
insert into public.invites (space_id, created_by) values ('80000000-0000-4000-8000-0000000000a0', pg_temp.u('01'));
insert into public.audit_log (space_id, actor_id, action) values ('80000000-0000-4000-8000-0000000000a0', pg_temp.u('01'), 'made_up.action');
insert into public.member_deactivations (space_id, user_id, reason, deactivated_at, from_day)
values ('80000000-0000-4000-8000-0000000000a0', pg_temp.u('11'), 'A made-up reason.', now(), current_date);
insert into public.files (id, space_id, owner_id, kind, r2_key, mime, size_bytes)
values ('80000000-0000-4000-8000-0000000000c1', '80000000-0000-4000-8000-0000000000a0', pg_temp.u('11'), 'pause_photo', 'made-up/photo', 'image/jpeg', 1000);
insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, reason, photo_file_id)
values ('80000000-0000-4000-8000-0000000000a0', pg_temp.u('11'), current_date + 2, current_date + 9, true, 'A made-up reason that is long enough.', '80000000-0000-4000-8000-0000000000c1');
insert into public.whatsapp_contacts (user_id, phone, verified_at) values (pg_temp.u('11'), '+2340000000011', now());
insert into public.website_registrations (space_id, season, first_name, email, whatsapp, focus)
values ('80000000-0000-4000-8000-0000000000a0', '2027', 'Made-up', 'oo-signup@example.test', '+2340000000099', '{}');
insert into public.events (key, space_id, title, starts_at, ends_at)
values ('oo-event', '80000000-0000-4000-8000-0000000000a0', 'Made-up event', now() + interval '3 days', now() + interval '3 days 2 hours');
insert into public.event_registrations (event_key, first_name, email, whatsapp) values ('oo-event', 'Made-up', 'oo-event@example.test', '+2340000000098');

-- The admin: none of the owner's rows.
select pg_temp.as_user(pg_temp.u('02'));
select is(pg_temp.seen('select 1 from public.payments where space_id = ''80000000-0000-4000-8000-0000000000a0'''), 0, 'admin: no payments');
select is(pg_temp.seen('select 1 from public.refunds where space_id = ''80000000-0000-4000-8000-0000000000a0'''), 0, 'admin: no refunds');
select is(pg_temp.seen('select 1 from public.invoices where space_id = ''80000000-0000-4000-8000-0000000000a0'''), 0, 'admin: no receipts');
select is(pg_temp.seen('select 1 from public.subscriptions where space_id = ''80000000-0000-4000-8000-0000000000a0'''), 0, 'admin: no memberships'' dates or plans');
select is(pg_temp.seen('select 1 from public.billing_customers where space_id = ''80000000-0000-4000-8000-0000000000a0'''), 0, 'admin: no billing emails');
select is(pg_temp.seen('select 1 from public.payment_methods where space_id = ''80000000-0000-4000-8000-0000000000a0'''), 0, 'admin: no cards');
select is(pg_temp.seen('select 1 from public.invites where space_id = ''80000000-0000-4000-8000-0000000000a0'''), 0, 'admin: no invites');
select is(pg_temp.seen('select 1 from public.audit_log where space_id = ''80000000-0000-4000-8000-0000000000a0'''), 0, 'admin: not the log');
select is(pg_temp.seen('select 1 from public.member_deactivations where space_id = ''80000000-0000-4000-8000-0000000000a0'''), 0, 'admin: no deactivations');
select is(pg_temp.seen('select 1 from public.files where id = ''80000000-0000-4000-8000-0000000000c1'''), 0, 'admin: not the photo on a pause request');
select throws_ok($$ insert into public.invites (space_id, created_by) values ('80000000-0000-4000-8000-0000000000a0', '80000000-0000-4000-8000-000000000002') $$,
  '42501', null, 'admin: can''t make an invite');
select lives_ok($$ update public.memberships set status = 'inactive' where user_id = '80000000-0000-4000-8000-000000000011' $$, 'admin: the update runs');
reset role;
select is((select status::text from public.memberships where user_id = pg_temp.u('11')), 'active', 'admin: but no member is deactivated by it');
select pg_temp.as_user(pg_temp.u('02'));

-- The admin: the owner's functions refuse.
select throws_ok($$ select public.admin_payment_overview('80000000-0000-4000-8000-0000000000a0') $$, '42501', null, 'admin: not the payments page');
select throws_ok($$ select public.admin_membership_due('80000000-0000-4000-8000-0000000000a0', '80000000-0000-4000-8000-000000000011') $$, '42501', null, 'admin: not what a member owes');
select throws_ok($$ select public.admin_settle_membership_exit('80000000-0000-4000-8000-0000000000a0', gen_random_uuid(), 'waived', null) $$, '42501', null, 'admin: can''t settle an exit');
select throws_ok($$ select public.space_plan('80000000-0000-4000-8000-0000000000a0') $$, '42501', null, 'admin: not the group''s plan');
select is((select count(*)::int from public.member_plan_history('80000000-0000-4000-8000-0000000000a0')), 0, 'admin: no plan history');
select throws_ok($$ select public.add_free_day('80000000-0000-4000-8000-0000000000a0', current_date + 5, 'A made-up reason.') $$, '42501', null, 'admin: can''t add a free day');
select throws_ok($$ select public.remove_free_day('80000000-0000-4000-8000-0000000000a0', current_date + 5) $$, '42501', null, 'admin: can''t remove a free day');
select throws_ok($$ select public.deactivate_member('80000000-0000-4000-8000-0000000000a0', '80000000-0000-4000-8000-000000000011', 'A made-up reason.') $$, '42501', null, 'admin: can''t deactivate');
select throws_ok($$ select public.reactivate_member('80000000-0000-4000-8000-0000000000a0', '80000000-0000-4000-8000-000000000011', null) $$, '42501', null, 'admin: can''t reactivate');
reset role;
select throws_ok($$ select public.reserve_admin_refund('80000000-0000-4000-8000-0000000000a0', '80000000-0000-4000-8000-0000000000b3', '80000000-0000-4000-8000-000000000002', 'A made-up reason.') $$,
  '42501', null, 'admin: the payments Worker''s refund is refused');
select pg_temp.as_user(pg_temp.u('02'));

-- The admin: shared lists without emails, numbers, dates or the photo.
select is((select count(*)::int from jsonb_array_elements(public.admin_members('80000000-0000-4000-8000-0000000000a0')) e where e ? 'email' and e ->> 'email' is not null), 0, 'admin: Members has no emails');
select is((select e ->> 'subscription_status' from jsonb_array_elements(public.admin_members('80000000-0000-4000-8000-0000000000a0')) e where e ->> 'user_id' = pg_temp.u('11')::text), 'active', 'admin: a membership''s state');
select is((select e ->> 'current_period_end' from jsonb_array_elements(public.admin_members('80000000-0000-4000-8000-0000000000a0')) e where e ->> 'user_id' = pg_temp.u('11')::text), null, 'admin: not its date');
select is((select e ->> 'email' from jsonb_array_elements(public.admin_season_signups('80000000-0000-4000-8000-0000000000a0')) e), null, 'admin: Who signed up has no email');
select is((select e ->> 'whatsapp' from jsonb_array_elements(public.admin_season_signups('80000000-0000-4000-8000-0000000000a0')) e), null, 'admin: nor a WhatsApp number');
select is((public.admin_event_registrations('oo-event') ->> 'count')::int, 1, 'admin: how many registered');
select is(jsonb_array_length(public.admin_event_registrations('oo-event') -> 'registrations'), 0, 'admin: not who');
select is((select e ->> 'photo_file_id' from jsonb_array_elements(public.pause_requests_for_admin('80000000-0000-4000-8000-0000000000a0')) e), null, 'admin: a pause request without its photo');
select is((select (e ->> 'has_photo')::boolean from jsonb_array_elements(public.pause_requests_for_admin('80000000-0000-4000-8000-0000000000a0')) e), true, 'admin: but that there is one');
select is((select e ->> 'reason' from jsonb_array_elements(public.pause_requests_for_admin('80000000-0000-4000-8000-0000000000a0')) e), 'A made-up reason that is long enough.', 'admin: and its reason');

-- One WhatsApp number at a time: it's logged, and an admin has 20 in 24 hours.
select is(public.member_whatsapp('80000000-0000-4000-8000-0000000000a0', '80000000-0000-4000-8000-000000000011') ->> 'whatsapp', '+2340000000011', 'admin: one member''s number');
reset role;
select is((select count(*)::int from public.audit_log where actor_id = pg_temp.u('02') and action = 'member.whatsapp_shown' and target_id = pg_temp.u('11')), 1, 'the look is in the log');
select is((select details::text from public.audit_log where actor_id = pg_temp.u('02') and action = 'member.whatsapp_shown'), '{"found": true}', 'without the number');
insert into public.audit_log (space_id, actor_id, action, target_table, target_id)
select '80000000-0000-4000-8000-0000000000a0', pg_temp.u('04'), 'member.whatsapp_shown', 'profiles', pg_temp.u('11') from generate_series(1, 19);
select pg_temp.as_user(pg_temp.u('04'));
select is((public.member_whatsapp('80000000-0000-4000-8000-0000000000a0', '80000000-0000-4000-8000-000000000011') ->> 'left_today')::int, 0, 'the 20th look');
select throws_ok($$ select public.member_whatsapp('80000000-0000-4000-8000-0000000000a0', '80000000-0000-4000-8000-000000000011') $$, 'P0001', 'whatsapp_limit', 'not a 21st in 24 hours');
select pg_temp.as_user(pg_temp.u('03'));
select throws_ok($$ select public.member_whatsapp('80000000-0000-4000-8000-0000000000a0', '80000000-0000-4000-8000-000000000011') $$, '42501', null, 'a moderator can''t');
select pg_temp.as_user(pg_temp.u('11'));
select throws_ok($$ select public.member_whatsapp('80000000-0000-4000-8000-0000000000a0', '80000000-0000-4000-8000-000000000011') $$, '42501', null, 'nor a member');

-- The member: her own, as before.
select is(pg_temp.seen('select 1 from public.payments where user_id = ''80000000-0000-4000-8000-000000000011'''), 1, 'member: her own payment');
select is(pg_temp.seen('select 1 from public.files where id = ''80000000-0000-4000-8000-0000000000c1'''), 1, 'member: her own photo');

-- The owner: everything, as before.
select pg_temp.as_user(pg_temp.u('01'));
select is(pg_temp.seen('select 1 from public.payments where space_id = ''80000000-0000-4000-8000-0000000000a0'''), 1, 'owner: payments');
select is(pg_temp.seen('select 1 from public.subscriptions where space_id = ''80000000-0000-4000-8000-0000000000a0'''), 1, 'owner: memberships');
select is(pg_temp.seen('select 1 from public.audit_log where space_id = ''80000000-0000-4000-8000-0000000000a0'''), 22, 'owner: the log, with each look');
select is(pg_temp.seen('select 1 from public.files where id = ''80000000-0000-4000-8000-0000000000c1'''), 1, 'owner: the photo');
select lives_ok($$ select public.admin_payment_overview('80000000-0000-4000-8000-0000000000a0') $$, 'owner: the payments page');
select is((select e ->> 'email' from jsonb_array_elements(public.admin_members('80000000-0000-4000-8000-0000000000a0')) e where e ->> 'user_id' = '80000000-0000-4000-8000-000000000011'), 'oo-11@example.test', 'owner: emails');
select is(jsonb_array_length(public.admin_event_registrations('oo-event') -> 'registrations'), 1, 'owner: who registered');
select is((select e ->> 'photo_file_id' from jsonb_array_elements(public.pause_requests_for_admin('80000000-0000-4000-8000-0000000000a0')) e), '80000000-0000-4000-8000-0000000000c1', 'owner: the photo''s file');

select * from finish();
rollback;
