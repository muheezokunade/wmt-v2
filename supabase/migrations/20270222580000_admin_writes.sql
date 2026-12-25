-- ADMIN-WRITES. Who is in a group, and its invites, change only through the app's own functions, which hold the rules
-- (who may do it, a reason, the money, what the owner alone may do) and keep the record. No screen writes them directly.
--
-- Run while people use the app: someone joining holds the invite and then wants memberships, and the owner's settings take them
-- the other way round, so this update and a member could each wait for the other until the database cancels one of them. It looks
-- for that after a second (deadlock_timeout). The two waits here are shorter than that together, and then it lets go of both.
do $$
declare
  v_before text := current_setting('lock_timeout');
  v_until timestamptz := clock_timestamp() + interval '60 seconds';  -- then it stops, nothing done, and the release tries again later
begin
  if (select s.setting::integer from pg_catalog.pg_settings s where s.name = 'deadlock_timeout') <= 900 then    -- in milliseconds
    raise exception 'ADMIN-WRITES: deadlock_timeout is %, too short for the two waits below', current_setting('deadlock_timeout');
  end if;
  loop
    begin
      perform set_config('lock_timeout', '400ms', true);  -- for each table; everyone who asks after this waits behind it
      lock table public.invites in access exclusive mode;
      lock table public.memberships in access exclusive mode;
      exit;
    exception when lock_not_available then             -- lets go of both; those waiting go first
      if clock_timestamp() > v_until then raise exception 'ADMIN-WRITES: memberships and invites stayed in use too long; run this update again'; end if;
      perform pg_sleep(0.1);
    end;
  end loop;
  perform set_config('lock_timeout', v_before, true);
end $$;

drop policy if exists memberships_update on public.memberships;
revoke update on public.memberships from anon, authenticated;
revoke update (status) on public.memberships from anon, authenticated;

drop policy if exists invites_insert on public.invites;
drop policy if exists invites_update on public.invites;
revoke insert, update on public.invites from anon, authenticated;
revoke insert (space_id, role, max_uses, expires_at), update (revoked_at) on public.invites from anon, authenticated;
