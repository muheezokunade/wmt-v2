-- ADMIN-DAY-WORDS (Muheez and the Reviewer, 2 January): which reason the group's owner and admins are shown for a day missed
-- for a compulsory item:
-- * one of the member's own MUST actions was left: its name ("Left undone: <the action> (MUST)"), on the page for that day;
-- * none was, and their own actions were under the standard: "under", as on any other day under the standard;
-- * neither: the one "compulsory" form, as before.
-- One helper, private.admin_miss, decides for missed_day_page, missed_days_for_admin (the list and the Undo page, which give no
-- name) and admin_day_pcts (the % in the list's heading), so the three always agree. It goes by the page's own rules for which
-- actions an admin is shown. Opening a day is still written to the audit log with the day only.
-- As they were: the member's own page, the family's, the buddy's and the 7-day average. No table, grant or signature changes;
-- the app before this ignores the new key.
-- Undo by itself: scripts/oneoff/2027-01-admin-day-words-undo.sql, before 20270222997590's.

-- For an admin, a day missed for a compulsory item: {"musts": [titles]}, {"under": true}, or {} for the one form. Null: any other day.
create function private.admin_miss(r public.day_results)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lock timestamptz;
  v_rows integer;
  v_total integer;
  v_done integer;
  v_musts jsonb;
  v_standard integer;
begin
  if not coalesce(private.compulsory_left(r), false) then return null; end if;
  -- missed_day_page's own rules: when ticking closed, which actions are shown, and a tick after the close.
  v_lock := coalesce(
    (select max(u.open_until) from public.slept_off_uses u where u.space_id = r.space_id and u.user_id = r.user_id and u.day = r.day),
    least((select m.lock_at from private.day_lock_marks m where m.space_id = r.space_id and m.user_id = r.user_id and m.day = r.day),
          (select q.lock_due from private.day_close_queue q where q.space_id = r.space_id and q.user_id = r.user_id and q.day = r.day)),
    private.lock_at(r.space_id, r.user_id, r.day));
  select count(*) into v_rows from private.tasks_on(r.space_id, r.user_id, r.day) k where k.builtin is null;
  with t as (
    select k.title, k.must, d.ticked_at, coalesce(d.done, false) as done, coalesce(d.done, false) and d.ticked_at >= v_lock as after_close
      from private.tasks_on(r.space_id, r.user_id, r.day) k
      left join public.task_days d on d.task_id = k.id and d.day = r.day
     where k.builtin is null and (v_rows = r.tasks_total or not k.excused)
  ), c as (
    select t.*, t.done and not (t.after_close and (select count(*) from t x where x.done) > r.tasks_done) as counted from t
  )
  select count(*), count(*) filter (where c.counted), jsonb_agg(c.title order by c.ticked_at, c.title) filter (where c.must and not c.counted)
    into v_total, v_done, v_musts from c;
  if v_musts is not null then return jsonb_build_object('musts', v_musts); end if;
  v_standard := coalesce((select s.daily_standard_pct from public.space_settings s where s.space_id = r.space_id), 80);
  if v_total > 0 and r.tasks_total > 0 and r.pct < v_standard and floor(v_done * 100.0 / v_total) < v_standard then
    return '{"under": true}'::jsonb;
  end if;
  return '{}'::jsonb;
end;
$$;
revoke all on function private.admin_miss(public.day_results) from public, anon, authenticated, service_role;

create function pg_temp.adw_patch(p_fn regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
begin
  if v_n <> 1 then
    raise exception 'ADMIN-DAY-WORDS: % has changed (found % times): %', p_fn, v_n, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

select pg_temp.adw_patch('public.missed_day_page(uuid, date, uuid)',
$o$  v_dp private.day_prayers;
begin$o$,
$n$  v_dp private.day_prayers;
  v_miss jsonb;               -- ADMIN-DAY-WORDS
begin$n$);

select pg_temp.adw_patch('public.missed_day_page(uuid, date, uuid)',
$o$  if private.compulsory_left(r) then
    v_page := (v_page - 'pct' - 'done' - 'total' - 'tasks') || jsonb_build_object('reason', 'compulsory');
  end if;$o$,
$n$  -- ADMIN-DAY-WORDS: her own MUST by its name, or the plain "under" where that holds too (private.admin_miss).
  v_miss := private.admin_miss(r);
  if v_miss ? 'under' then
    v_page := v_page || jsonb_build_object('reason', 'under');
  elsif v_miss is not null then
    v_page := (v_page - 'pct' - 'done' - 'total' - 'tasks') || jsonb_build_object('reason', 'compulsory') || v_miss;
  end if;$n$);

select pg_temp.adw_patch('public.missed_days_for_admin(uuid)',
$o$                 'pct', case when private.compulsory_left(r) then null else r.pct end,   -- PRAYERS-APART
                 'blocked', r.blocked,
                 'must_missed', case when private.compulsory_left(r) then null else r.must_missed end,
                 'reason', case when private.compulsory_left(r) then 'compulsory' else private.missed_reason(r) end,$o$,
$n$                 -- ADMIN-DAY-WORDS: w.x is null but for a compulsory miss; 'under' reads exactly as any day under the standard.
                 'pct', case when w.x is null or w.x ? 'under' then r.pct end,
                 'blocked', r.blocked,
                 'must_missed', case when w.x is null then r.must_missed when w.x ? 'under' then false end,
                 'reason', case when w.x is null then private.missed_reason(r) when w.x ? 'under' then 'under' else 'compulsory' end,$n$);

select pg_temp.adw_patch('public.missed_days_for_admin(uuid)',
$o$               from public.day_results r join public.profiles p on p.id = r.user_id
               -- MOVED-NOT-LATE: each$o$,
$n$               from public.day_results r join public.profiles p on p.id = r.user_id
               cross join lateral (select private.admin_miss(r) as x offset 0) w   -- ADMIN-DAY-WORDS: once for each day
               -- MOVED-NOT-LATE: each$n$);

select pg_temp.adw_patch('public.admin_day_pcts(uuid, uuid[], date[])',
$o$case when private.compulsory_left(r) then null else r.pct end$o$,
$n$case when coalesce(private.admin_miss(r) ? 'under', true) then r.pct end   -- ADMIN-DAY-WORDS: as the list$n$);

drop function pg_temp.adw_patch(regprocedure, text, text);
