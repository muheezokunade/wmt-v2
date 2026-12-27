-- PRAYERS-APART part 2 (Reviewer, #830 27 Dec 17:55): released about a week after 20270222997500, once yesterday's
-- app is gone from members' phones. It reads pct from day_results and would break.
--
-- * Only the member reads pct and must_missed on day_results. The app reads them through my_day_results (her own) and
--   admin_day_pcts (an admin), both from 997500.
-- * Anyone but the member reads a day missed for a compulsory item (an own MUST or a prayer) from the start date in one
--   form, "compulsory", with no %, no counts, no list and no must_missed: missed_days_for_admin (and so the Undo page)
--   and an admin's missed_day_page. Days missed for being under the standard or for something overdue stay as they are.
--
-- Patched from the live body; each patch refuses if the body has changed. Undo by itself:
-- scripts/oneoff/2027-01-prayers-apart-reads-undo.sql.

revoke select (pct, must_missed) on public.day_results from authenticated;

create function pg_temp.pa_patch(p_fn regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
begin
  if v_n <> 1 then
    raise exception 'PRAYERS-APART part 2: % has changed (found % times): %', p_fn, v_n, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- The admin's missed days and the Undo page: one form.
select pg_temp.pa_patch('public.missed_days_for_admin(uuid)',
$o$                 'day', r.day, 'pct', r.pct, 'blocked', r.blocked, 'must_missed', r.must_missed, 'reason', private.missed_reason(r),$o$,
$n$                 'day', r.day,
                 'pct', case when private.compulsory_left(r) then null else r.pct end,   -- PRAYERS-APART
                 'blocked', r.blocked,
                 'must_missed', case when private.compulsory_left(r) then null else r.must_missed end,
                 'reason', case when private.compulsory_left(r) then 'compulsory' else private.missed_reason(r) end,$n$);

-- An admin's missed-day page: the same.
select pg_temp.pa_patch('public.missed_day_page(uuid, date, uuid)',
$o$  -- An admin looked at a member's day: who, whose and which day. Never which actions.$o$,
$n$  -- PRAYERS-APART: a day missed for a compulsory item (an own MUST or a prayer), one form, with no %, counts or list.
  if private.compulsory_left(r) then
    v_page := (v_page - 'pct' - 'done' - 'total' - 'tasks') || jsonb_build_object('reason', 'compulsory');
  end if;

  -- An admin looked at a member's day: who, whose and which day. Never which actions.$n$);


-- The helper goes, so a later update in the same session can make its own.
drop function pg_temp.pa_patch(regprocedure, text, text);
