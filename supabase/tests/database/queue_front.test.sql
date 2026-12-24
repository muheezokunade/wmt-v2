-- QUEUE-FRONT: reminder emails (still switched off: no mail provider). Two faults seen with 112 made-up members:
-- people who have had their two emails stayed at the front of the queue and held up everyone behind them, and a reminder could go
-- out after the deadline it is about. Synthetic people only; rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(10);

create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('fd770000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.note(p_n int, p_kind text, p_key text, p_at timestamptz, p_status text default 'off') returns void language sql as $$
  insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key, urgent, send_after, push_status, email_status, email_claimed_at)
  select id, pg_temp.u(p_n), p_kind, 'For ' || p_n, 'A made-up reminder.', '/today', p_key, true, p_at, 'no_device', p_status, case when p_status = 'sent' then p_at end
    from public.spaces where slug = 'wmt' $$;
-- One run of the Worker: claims, sends, and says it was sent. The answer is who got one.
create function pg_temp.claimed() returns text language plpgsql as $$
declare v_ids uuid[]; v_who text;
begin
  select array_agg(c.id), string_agg(split_part(c.email, '-', 2)::int::text, ' ' order by split_part(c.email, '-', 2)::int) into v_ids, v_who
    from public.claim_emails(10) c;
  perform public.report_email(i, true, null) from unnest(v_ids) i;
  return coalesce(v_who, 'nobody');
end $$;

insert into auth.users (id, email) select pg_temp.u(n), 'queue-' || lpad(n::text, 2, '0') || '-x@example.test' from generate_series(1, 20) n;
insert into public.memberships (space_id, user_id) select s.id, pg_temp.u(n) from public.spaces s, generate_series(1, 20) n where s.slug = 'wmt';

-- 1. Twelve people have had two today and are owed a third. Two behind them have had none.
select set_config('wmt.test_now', '2027-03-10 08:10+01', true);
select pg_temp.note(n, 'system', 'q:first' || k, ('2027-03-10 06:0' || k || '+01')::timestamptz, 'sent') from generate_series(1, 12) n, generate_series(1, 2) k;
select pg_temp.note(n, 'system', 'q:third', '2027-03-10 08:00+01') from generate_series(1, 12) n;
select pg_temp.note(13, 'system', 'q:mine', '2027-03-10 08:05+01'), pg_temp.note(14, 'system', 'q:mine', '2027-03-10 08:06+01');
select is(pg_temp.claimed(), '13 14', 'people who''ve had their two don''t hold up the two behind them');
select is((select count(*)::int from public.notifications where dedupe_key = 'q:third' and email_status = 'off'), 12, 'and they still get no third');

-- 2. Three waiting for one person: two go, in one run or over two.
select pg_temp.note(15, 'system', 'q:three' || k, '2027-03-10 08:07+01') from generate_series(1, 3) k;
select is(pg_temp.claimed(), '15 15', 'two a day each, as before');
select is(pg_temp.claimed(), 'nobody', 'and not the third in the next run');

-- 2b. The same for people whose address can't be written to (Claude 9).
insert into auth.users (id, email) select pg_temp.u(n), case when n % 2 = 0 then 'no-address-' || n end from generate_series(31, 42) n;
insert into public.memberships (space_id, user_id) select s.id, pg_temp.u(n) from public.spaces s, generate_series(31, 42) n where s.slug = 'wmt';
select pg_temp.note(n, 'system', 'q:nowhere', '2027-03-10 08:01+01') from generate_series(31, 42) n;
select pg_temp.note(14, 'system', 'q:behind', '2027-03-10 08:08+01');
select is(pg_temp.claimed(), '14', 'nor do people without a usable address');

-- 3. A voice note due at 9:00: worth sending before, not after, and not once it's in.
insert into public.miss_items (id, space_id, owner_id, member_id, day, kind, due_at, min_seconds, status, submitted_at)
select ('fd770000-0000-4000-8000-0000000001' || n)::uuid, s.id, pg_temp.u(n), pg_temp.u(n), '2027-03-09', 'reflection_note', '2027-03-10 09:00+01', 300,
       (case when n = 17 then 'submitted' else 'open' end)::public.miss_item_status, case when n = 17 then '2027-03-10 08:00+01'::timestamptz end
  from public.spaces s, generate_series(16, 18) n where s.slug = 'wmt';
select pg_temp.note(n, 'deadline', 'item:fd770000-0000-4000-8000-0000000001' || n || ':1h', '2027-03-10 08:05+01') from generate_series(16, 17) n;
select is(pg_temp.claimed(), '16', 'the one still owed is reminded; the one who has sent it isn''t');
select pg_temp.note(18, 'deadline', 'item:fd770000-0000-4000-8000-000000000118:1h', '2027-03-10 08:05+01');
select set_config('wmt.test_now', '2027-03-10 09:05+01', true);
select is(pg_temp.claimed(), 'nobody', 'after 9:00 nobody is told to send it by 9:00');

-- 4. "One hour to the lock", for the 10th: until 23:00 on their own clock.
select pg_temp.note(19, 'last_call', 'lastcall:2027-03-10', '2027-03-10 22:05+01'), pg_temp.note(20, 'last_call', 'lastcall:2027-03-10', '2027-03-10 22:05+01');
update public.profiles set time_zone = 'Europe/London' where id = pg_temp.u(20);
select set_config('wmt.test_now', '2027-03-10 23:05+01', true);
select is(pg_temp.claimed(), '20', 'five past eleven in Lagos: only the one in London, where it''s five past ten');

select ok(not has_function_privilege('authenticated', 'public.claim_emails(integer)', 'execute') and has_function_privilege('service_role', 'public.claim_emails(integer)', 'execute'),
  'still only the notify Worker can claim');
select is(has_function_privilege('authenticated', to_regprocedure('private.email_in_time(public.notifications,timestamp with time zone)'), 'execute'), false, 'and nobody else can ask the new function');

select * from finish();
rollback;
