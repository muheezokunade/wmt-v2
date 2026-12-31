-- LATE-FAST (Reviewer, #830 29 Dec 15:43 and 16:04): the Missed days page's "late" part called private.lock_at twice for
-- every tick of the space's last 90 days (1.2 million ticks with 1,000 members). lock_at is a SQL function with two lookups,
-- so it isn't inlined, and the page went past the app's 8-second limit: "Undo a missed day" and "Ticks that arrived late"
-- couldn't open, and the list lost its reasons.
--
-- The same answer, worked out differently: the space's lock time once, each member's time zone once (from the space's
-- memberships, one row each), the 90 days' start once (private.rules_now() was also called for every tick), and lock_at's
-- own arithmetic in the query, with its 02:00 rule and the 23:00 default when the space has no settings row. Anyone whose ticks are here without a membership row keeps private.member_time_zone per tick,
-- exactly as before. Which rows come back doesn't change (supabase/tests/database/late_fast.test.sql compares the whole
-- answer with the old function's).
--
-- Times, the whole page as the admin calls it (scripts/perf on #1035 with Thursday's six, made-up people, 90 days of ticks
-- with the five prayers):
--   100 members, 127,000 ticks, all on time:        after 72-89 ms
--   1,000 members, 1.24 million ticks, all on time: after 0.57-0.80 s (median of three 0.59 s); before over 120 s
--   with 3% of ticks late and 1% the next morning (scripts/perf/late-fast-compare.sql), lock at 23:00 / 01:00:
--     100 members:   before 17.9 s / 15.9 s, after under 0.1 s; 2,373 / 1,156 late days, the same answer
--     1,000 members: before 152.9 s / 171.5 s, after 0.99 s / 0.78 s; 24,167 / 11,987 late days, the same answer
-- Changed in place: the function's text is checked to appear exactly once, so updates waiting to change other parts of it
-- keep theirs. Undo: scripts/oneoff/2027-01-late-fast-undo.sql (puts the old text back the same way).

create function pg_temp.lf_patch(p_fn regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
begin
  if v_n <> 1 then
    raise exception 'LATE-FAST: % has changed (found % times): %', p_fn, v_n, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

select pg_temp.lf_patch('public.missed_days_for_admin(uuid)',
$o$                       from public.task_days t
                      where t.space_id = p_space and t.synced_at > private.rules_now() - interval '90 days'
                        -- A tick (not an untick), made before its day closed, that reached us after (c614).
                        and t.done and t.ticked_at < private.lock_at(t.space_id, t.owner_id, t.day)
                        and t.synced_at > private.lock_at(t.space_id, t.owner_id, t.day)
$o$,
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
$n$);

drop function pg_temp.lf_patch(regprocedure, text, text);
