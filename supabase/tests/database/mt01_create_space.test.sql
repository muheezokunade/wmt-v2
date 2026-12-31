-- MT-01: a member makes their own Space. Own rows only (mt01-*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(48);
-- The restore test runs this on a copy of a live group too, where the switch may be on. Only then is "made switched off" skipped: a fresh database still
-- checks it, because it has no people. Rolls back.
select set_config('wmt.live_on', (exists (select 1 from public.profiles) and enabled)::text, true) from public.platform_flags where key = 'create_space';

insert into auth.users (id, email) select ('01000000-0000-4000-8000-0000000000e' || n)::uuid, 'mt01-' || n || '@example.test' from generate_series(1, 3) n;
update public.profiles set time_zone = 'Europe/London' where id = '01000000-0000-4000-8000-0000000000e1';
create function pg_temp.act_as(n int, p_aal text default 'aal1') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '01000000-0000-4000-8000-0000000000e' || n, 'role', 'authenticated', 'aal', p_aal)::text, true) $$;
create temp table made (n int, j jsonb);
create function pg_temp.make(n int, p_name text, p_rules jsonb default '{}', p_fee bigint default 0, p_trial int default 0, p_uses int default 30) returns jsonb language plpgsql as $$
declare v jsonb;
begin perform pg_temp.act_as(n); v := public.create_space(p_name, p_rules, p_fee, p_trial, p_uses); insert into made values (n, v); return v; end $$;
create function pg_temp.space(p_slug text) returns uuid language sql as $$ select id from public.spaces where slug = p_slug $$;

-- Off until it's turned on.
select case when current_setting('wmt.live_on') = 'true' then skip('mt01_create_space: create_space has been switched on since it was made', 1) else
  is((select enabled from public.platform_flags where key = 'create_space'), false, 'MT-01: it''s made switched off') end;
update public.platform_flags set enabled = false where key = 'create_space';
select throws_ok($$ select pg_temp.make(1, 'Mt01 Circle') $$, 'PT503', 'feature_paused', 'MT-01: and while it is, nobody can make a Space');
update public.platform_flags set enabled = true where key = 'create_space';
select ok((select count(*) = 4 from unnest(array['payments_checkout', 'file_uploads', 'move_me', 'create_space']) k
            where (select pg_get_constraintdef(oid) from pg_constraint where conname = 'platform_flags_key_check') like '%''' || k || '''%'), 'MT-01: the flags that were allowed before still are');

-- The wizard's answers become the Space.
select lives_ok($$ select pg_temp.make(1, '  Mt01   Ihsan Circle, Lagos ', '{"daily_standard_pct": 70, "lock_time": "22:00", "miss_buddy_note": false, "leave_credits_per_month": 2}', 0, 0, 12) $$, 'MT-01: a member makes a Space');
select is((select j ->> 'slug' from made), 'mt01-ihsan-circle-lagos', 'MT-01: with an address made from its name');
select is((select name || ' / ' || status || ' / ' || charging || ' / ' || (created_by = '01000000-0000-4000-8000-0000000000e1') from public.spaces where id = pg_temp.space('mt01-ihsan-circle-lagos')),
  'Mt01 Ihsan Circle, Lagos / active / off / true', 'MT-01: the name tidied, open, and free');
select is((select daily_standard_pct || ' ' || lock_time || ' ' || miss_reflection_note || ' ' || miss_buddy_note || ' ' || coalesce(miss_pledge_kobo, 0) || ' ' || leave_credits_per_month || ' ' || leave_credits_max || ' ' || default_time_zone || ' ' || membership_fee_kobo
            from public.space_settings where space_id = pg_temp.space('mt01-ihsan-circle-lagos')), '70 22:00:00 true false 0 2 4 Europe/London 0', 'MT-01: the rules as chosen, the rest as usual, in the owner''s time zone');
select is((select string_agg(user_id || ' ' || role || ' ' || status, ',') from public.memberships where space_id = pg_temp.space('mt01-ihsan-circle-lagos')),
  '01000000-0000-4000-8000-0000000000e1 owner active', 'MT-01: whoever made it is its owner, and its only member');
select is((select count(*)::int from public.reward_rules where space_id = pg_temp.space('mt01-ihsan-circle-lagos')), (select count(*)::int from public.reward_rules where space_id = (select id from public.spaces where slug = 'wmt')), 'MT-01: XP works there from the start');
select is((select count(*)::int from public.member_plans where space_id = pg_temp.space('mt01-ihsan-circle-lagos')), 0, 'MT-01: nothing to pay');
select is((select count(*)::int from public.audit_log where action = 'space.created' and space_id = pg_temp.space('mt01-ihsan-circle-lagos')), 1, 'MT-01: written down');

-- The invite.
select is((select role || ' ' || max_uses from public.invites where code = (select j ->> 'code' from made)), 'member 12', 'MT-01: the link lets in members, as many as asked for');
select pg_temp.act_as(2);
select lives_ok($$ select public.join_space((select j ->> 'code' from made limit 1)) $$, 'MT-01: a friend joins with it');
select is((select role::text from public.memberships where space_id = pg_temp.space('mt01-ihsan-circle-lagos') and user_id = '01000000-0000-4000-8000-0000000000e2'), 'member', 'MT-01: as a member');
grant all on made to authenticated;
set local role authenticated;
select pg_temp.act_as(3);
select is((select count(*)::int from public.spaces where slug like 'mt01-%') + (select count(*)::int from public.space_settings where default_time_zone = 'Europe/London'), 0, 'MT-01: nobody else can see it');
select throws_ok($$ insert into public.spaces (slug, name) values ('mt01-direct', 'Direct') $$, '42501', null, 'MT-01: there''s no other way to make one');
select pg_temp.act_as(2);
reset role;

-- A price waits for the platform.
select is(pg_temp.make(1, 'Mt01 Paid', '{}', 300000, 7) ->> 'charging', 'waiting', 'MT-01: a price is asked for');
select is((select membership_fee_kobo || ' ' || trial_days || ' ' || s.asked_fee_kobo || ' ' || s.asked_trial_days from public.space_settings x join public.spaces s on s.id = x.space_id where s.slug = 'mt01-paid'), '0 0 300000 7', 'MT-01: and not charged yet');
set local role authenticated;
select pg_temp.act_as(1, 'aal2');
select throws_ok($$ update public.space_settings set membership_fee_kobo = 300000 where space_id = pg_temp.space('mt01-paid') $$, '42501', null, 'MT-01: the owner can''t set it another way');
select throws_ok($$ update public.spaces set charging = 'allowed' where id = pg_temp.space('mt01-paid') $$, '42501', null, 'MT-01: or allow it herself');
select throws_ok($$ update public.space_settings set daily_standard_pct = 75 where space_id = pg_temp.space('mt01-paid') $$, '42501', null, 'AUD2-07: nor the other rules directly: only through save_owner_settings, behind its switch');
reset role;
select throws_ok($$ update public.space_settings set membership_fee_kobo = 300000 where space_id = pg_temp.space('mt01-paid') $$, '42501', 'charging_not_allowed', 'MT-01: whoever writes the settings, the guard refuses a price before it''s allowed');
update public.spaces set charging = 'allowed', asked_fee_kobo = null, asked_trial_days = null where slug = 'mt01-paid';
select lives_ok($$ update public.space_settings set membership_fee_kobo = 300000 where space_id = pg_temp.space('mt01-paid') $$, 'MT-01: once allowed, she can charge');
select is((select charging from public.spaces where slug = 'wmt'), 'allowed', 'MT-01: WMT is as it was');

-- A free Space never asks for a donation; one with a price can.
select pg_temp.act_as(1, 'aal2');
select set_config('role', 'authenticated', true);
select throws_ok($$ update public.space_settings set miss_pledge_kobo = 200000 where space_id = pg_temp.space('mt01-ihsan-circle-lagos') $$, '42501', null, 'MT-01: the owner of a free Space can''t ask for donations straight in the settings');
select throws_ok($$ update public.spaces set takes_donations = true where id = pg_temp.space('mt01-ihsan-circle-lagos') $$, '42501', null, 'MT-01: or allow them herself');
reset role;
select throws_ok($$ update public.space_settings set miss_pledge_kobo = 200000 where space_id = pg_temp.space('mt01-ihsan-circle-lagos') $$, 'P0001', 'donations_off', 'MT-01: whoever writes the settings, a free Space can''t ask for donations (the guard)');
select lives_ok($$ update public.space_settings set miss_pledge_kobo = 200000 where space_id = pg_temp.space('mt01-paid') $$, 'MT-01: one with a price can ask');
reset role;
insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, amount_kobo, status)
  select pg_temp.space('mt01-paid'), '01000000-0000-4000-8000-0000000000e1', '01000000-0000-4000-8000-0000000000e1', d, 'donation', now(), 200000, st::public.miss_item_status
    from (values (date '2027-01-01', 'open'), (date '2027-01-02', 'confirmed')) v (d, st);
update public.space_settings set membership_fee_kobo = 0 where space_id = pg_temp.space('mt01-paid');
select is((select s.takes_donations || ' ' || coalesce(c.miss_pledge_kobo, 0) || ' ' || (select string_agg(status::text, ',' order by day) from public.miss_items where space_id = s.id) from public.spaces s join public.space_settings c on c.space_id = s.id where s.slug = 'mt01-paid'),
  'false 0 void,confirmed', 'MT-01: free again, they go off, and what was still owed is dropped');
select throws_ok($$ select pg_temp.make(2, 'Mt01 Bad', '{"miss_pledge_kobo": 200000}') $$, '22023', 'bad_rules', 'MT-01: the wizard can''t ask for one either');
select is((select takes_donations || ' ' || (c.miss_pledge_kobo is not null) from public.spaces s join public.space_settings c on c.space_id = s.id where s.slug = 'wmt'), 'true true', 'MT-01: WMT''s own stay as they were');

-- Refused, with nothing left behind.
select throws_ok($$ select pg_temp.make(2, 'ab') $$, '22023', 'bad_name', 'MT-01: too short a name');
select throws_ok($$ select pg_temp.make(2, 'We Move Tomorrow UK') $$, '22023', 'name_taken', 'MT-01: not WMT''s name');
select throws_ok($$ select pg_temp.make(2, 'W.M.T. Official') $$, '22023', 'name_taken', 'MT-01: however it''s written');
select lives_ok($$ select pg_temp.make(2, 'Mt01 wmtx friends') $$, 'MT-01: a name that only contains the letters is fine');
select throws_ok($$ select pg_temp.make(2, 'Mt01 Bad', '{"daily_standard_pct": 20}') $$, '22023', 'bad_rules', 'MT-01: not below the lowest standard');
select throws_ok($$ select pg_temp.make(2, 'Mt01 Bad', '{"lock_time": "15:00"}') $$, '22023', 'bad_rules', 'MT-01: not a day that closes at 3pm');
select throws_ok($$ select pg_temp.make(2, 'Mt01 Bad', '{"lock_time": "soon"}') $$, '22023', 'bad_rules', 'MT-01: not a time that isn''t one');
select throws_ok($$ select pg_temp.make(2, 'Mt01 Bad', '{"membership_fee_kobo": 500000}') $$, '22023', 'bad_rules', 'MT-01: not a setting the wizard doesn''t ask about');
select throws_ok($$ select pg_temp.make(2, 'Mt01 Bad', '{}', 50) $$, '22023', 'bad_price', 'MT-01: not a price of 50 kobo');
select throws_ok($$ select pg_temp.make(2, 'Mt01 Bad', '{}', 0, 0, 0) $$, '22023', 'bad_invite', 'MT-01: not a link for nobody');
select is((select count(*)::int from public.spaces where name = 'Mt01 Bad'), 0, 'MT-01: and none of those left a Space behind');

-- Addresses, and how many.
select is((select count(distinct slug)::int from public.spaces where name = 'Mt01 Same'), 0, 'MT-01: (no Space called Same yet)');
select pg_temp.make(1, 'Mt01 Same'), pg_temp.make(2, 'Mt01 Same');
select is((select count(distinct slug) || ' ' || bool_and(slug like 'mt01-same%') from public.spaces where name = 'Mt01 Same'), '2 true', 'MT-01: the same name twice gets two addresses');
select is(private.slug_from('نور'), 'space', 'MT-01: a name with no Latin letters still gets one');
select throws_ok($$ select pg_temp.make(1, 'Mt01 Fourth') $$, '22023', 'too_many_spaces', 'MT-01: three each');
update public.spaces set status = 'archived' where slug = 'mt01-paid';
select lives_ok($$ select pg_temp.make(1, 'Mt01 Fourth') $$, 'MT-01: one that''s closed for good doesn''t count');
select set_config('request.jwt.claims', '{}', true);
select throws_ok($$ select public.create_space('Mt01 Nobody', '{}') $$, '42501', 'not_signed_in', 'MT-01: signed out, no');
select * from finish();
rollback;
