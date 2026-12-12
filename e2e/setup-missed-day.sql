-- D-05: the staging test member missed a day two days ago, so the e2e can work through the loop
-- (Today's card → bail out of the voice note → upload the donation proof). STAGING ONLY (the
-- workflow refuses the production project before this runs). Run after setup-member.sql, which
-- settles anything left from the last run. Safe to run again.
\set ON_ERROR_STOP on
\if :{?email}
\else
  \set email 'qa-e2e@example.test'
\endif
-- One transaction, so the setting and the block that reads it run on the same connection: DB_URL
-- can be a transaction pooler, where each statement may land on another server connection
-- (12 Dec: "unrecognized configuration parameter wmt.e2e_email").
begin;
select set_config('wmt.e2e_email', :'email', true);
do $$
declare
  v_email text := current_setting('wmt.e2e_email');
  v_user uuid := (select id from auth.users where email = v_email);
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_day date := (now() at time zone 'Africa/Lagos')::date - 2;
begin
  if v_email !~ '^qa-e2e(\+pr\d+(-r\d+-a\d+(-miss[01])?)?)?@example\.test$' then raise exception 'Not a test member address'; end if;
  if v_user is null or v_space is null then raise exception 'Run setup-member first'; end if;
  -- Fresh fixture per browser attempt; refuse a reused row instead of deleting it.
  if v_email !~ '^qa-e2e\+pr\d+-r\d+-a\d+-miss[01]@example\.test
  insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds, amount_kobo) values
    (v_space, v_user, v_user, v_day, 'reflection_note', now() + interval '1 day', 300, null),
    (v_space, v_user, v_user, v_day, 'donation', now() + interval '3 days', null, 500000);
  -- Enough coins for the 100-coin bail-out.
  perform private.settle('coin_ledger', v_space, v_user, 'e2e:bail-coins:' || (extract(epoch from clock_timestamp()) * 1000)::bigint,
                         100, 'Test coins (staging e2e)', v_day);
end $$;
commit;
select 'Test member has a missed day with a voice note and a donation due' as done;
 then raise exception 'Dedicated missed-day fixture required'; end if;
  if exists (select 1 from public.miss_items where space_id=v_space and member_id=v_user and day=v_day) then raise exception 'Fixture already used'; end if;
  insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds, amount_kobo) values
    (v_space, v_user, v_user, v_day, 'reflection_note', now() + interval '1 day', 300, null),
    (v_space, v_user, v_user, v_day, 'donation', now() + interval '3 days', null, 500000);
  -- Enough coins for the 100-coin bail-out.
  perform private.settle('coin_ledger', v_space, v_user, 'e2e:bail-coins:' || (extract(epoch from clock_timestamp()) * 1000)::bigint,
                         100, 'Test coins (staging e2e)', v_day);
end $$;
commit;
select 'Test member has a missed day with a voice note and a donation due' as done;
