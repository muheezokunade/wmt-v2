-- F-02 step 2 drill (#478): one fake-push device for each of up to :accounts synthetic accounts and
-- :total urgent drill reminders spread across them, due now. Urgent, so the daily cap of 4 doesn't
-- apply. Nothing here touches a real member: f02-accounts.sql picks qa-proof accounts only.
--   psql "$DB_URL" -v sink=https://wmt-push-sink-staging.<sub>.workers.dev -v p256dh=... -v auth=...
--        -v tag=<run id> -v total=1000 -v accounts=50 -f f02-seed.sql
\set ON_ERROR_STOP on
\ir f02-accounts.sql
begin;
create temporary table drill_pick on commit drop as
  select row_number() over (order by user_id) - 1 as n, user_id, space_id
    from (select * from drill_accounts order by user_id limit :accounts) a;

do $$ begin
  if (select count(*) from drill_pick) = 0 then
    raise exception 'No qa-proof account can take part (each needs an active membership and no real device)';
  end if;
end $$;

insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
select user_id, :'sink' || '/drill/' || user_id, :'p256dh', :'auth', 'F-02 drill (fake push service)'
  from drill_pick
on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth;

insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key, urgent, send_after)
select p.space_id, p.user_id, 'system', 'F-02 drill',
       'A synthetic reminder for the staging delivery drill. Nothing to do.', '/today',
       'drill:f02:' || :'tag' || ':' || i, true, now()
  from generate_series(0, :total - 1) i
  join drill_pick p on p.n = i % (select count(*) from drill_pick)
on conflict (space_id, user_id, dedupe_key) do nothing;
commit;

select (select count(*) from public.push_subscriptions where endpoint like :'sink' || '/drill/%') as drill_devices,
       (select count(*) from public.notifications where dedupe_key like 'drill:f02:' || :'tag' || ':%'
                                                    and push_status = 'queued') as drill_reminders_queued;
