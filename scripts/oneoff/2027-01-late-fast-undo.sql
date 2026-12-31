-- Undo LATE-FAST (supabase/migrations/20270222997570_late_fast.sql): puts the Missed days page's "late" part back as it was,
-- with private.lock_at twice per tick. Changed in place, text checked to appear exactly once, so other updates' parts of the
-- function stay; run a second time it stops ("has changed (found 0 times)") and changes nothing. Afterwards the function is
-- byte for byte as before the update. Run as postgres:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f scripts/oneoff/2027-01-late-fast-undo.sql
-- The page is slow again afterwards (over 8 s on the live data), so run it only to take the update back.

create function pg_temp.lf_unpatch(p_fn regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
begin
  if v_n <> 1 then
    raise exception 'LATE-FAST undo: % has changed (found % times): %', p_fn, v_n, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

select pg_temp.lf_unpatch('public.missed_days_for_admin(uuid)',
$n$                       from public.task_days t
                       -- LATE-FAST: private.lock_at's own arithmetic (the 02:00 rule, 23:00 without a settings row), with the
                       -- space's lock time once and each member's time zone once, instead of twice for every tick.
                       cross join (select coalesce((select s.lock_time from public.space_settings s where s.space_id = p_space),
                                                   time '23:00') as lock_time) lt
                       left join (select m.user_id, private.member_time_zone(p_space, m.user_id) as tz
                                    from public.memberships m where m.space_id = p_space) z on z.user_id = t.owner_id
                       cross join lateral (
                         select ((t.day + case when lt.lock_time <= time '02:00' then 1 else 0 end) + lt.lock_time)
                                  at time zone coalesce(z.tz, private.member_time_zone(p_space, t.owner_id)) as lock_at) k
                      -- The 90 days' start once (a one-off subquery), not private.rules_now() for every tick.
                      where t.space_id = p_space and t.synced_at > (select private.rules_now() - interval '90 days')
                        -- A tick (not an untick), made before its day closed, that reached us after (c614).
                        and t.done and t.ticked_at < k.lock_at
                        and t.synced_at > k.lock_at
$n$,
$o$                       from public.task_days t
                      where t.space_id = p_space and t.synced_at > private.rules_now() - interval '90 days'
                        -- A tick (not an untick), made before its day closed, that reached us after (c614).
                        and t.done and t.ticked_at < private.lock_at(t.space_id, t.owner_id, t.day)
                        and t.synced_at > private.lock_at(t.space_id, t.owner_id, t.day)
$o$);

drop function pg_temp.lf_unpatch(regprocedure, text, text);
