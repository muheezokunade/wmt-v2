-- ADMIN-FORM (Reviewer, #830 29 Dec 17:52): the two admin patches of PRAYERS-APART part 2 (#989, 20270222997900), word for
-- word, a week early. From the start date, anyone but the member reads a day missed for a compulsory item (an own MUST or a
-- prayer) in one form, "compulsory", with no %, no counts, no list and no must_missed: missed_days_for_admin (and so the
-- Missed days list and the Undo page) and an admin's missed_day_page. Days missed for being under the standard or for
-- something overdue stay as they are. Without it, "missed · 100% · 3 of 3 done" tells an admin it was a prayer.
-- * Members (admin_members, Reviewer #830 29 Dec 18:18): the 7-day average leaves out the days missed for a compulsory item
--   (the family page's own rule), so an own MUST left and a prayer left give the same average.
-- * It changes no table, grant or column: yesterday's app reads the same keys, with pct and must_missed null and reason
--   "compulsory" (the "revoke" stays in 20270222997900 for 8 January).
-- * Changed in place: each text checked to appear exactly once (after 997570 and 997580, which change other lines of
--   missed_days_for_admin). The helper is dropped at the end.
-- Undo by itself: scripts/oneoff/2027-01-admin-form-undo.sql (before 997580's and 997570's undos).

create function pg_temp.af_patch(p_fn regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
begin
  if v_n <> 1 then
    raise exception 'ADMIN-FORM: % has changed (found % times): %', p_fn, v_n, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- The admin's missed days and the Undo page: one form.
select pg_temp.af_patch('public.missed_days_for_admin(uuid)',
$o$                 'day', r.day, 'pct', r.pct, 'blocked', r.blocked, 'must_missed', r.must_missed, 'reason', private.missed_reason(r),$o$,
$n$                 'day', r.day,
                 'pct', case when private.compulsory_left(r) then null else r.pct end,   -- PRAYERS-APART
                 'blocked', r.blocked,
                 'must_missed', case when private.compulsory_left(r) then null else r.must_missed end,
                 'reason', case when private.compulsory_left(r) then 'compulsory' else private.missed_reason(r) end,$n$);

-- An admin's missed-day page: the same.
select pg_temp.af_patch('public.missed_day_page(uuid, date, uuid)',
$o$  -- An admin looked at a member's day: who, whose and which day. Never which actions.$o$,
$n$  -- PRAYERS-APART: a day missed for a compulsory item (an own MUST or a prayer), one form, with no %, counts or list.
  if private.compulsory_left(r) then
    v_page := (v_page - 'pct' - 'done' - 'total' - 'tasks') || jsonb_build_object('reason', 'compulsory');
  end if;

  -- An admin looked at a member's day: who, whose and which day. Never which actions.$n$);


-- Members (admin_members): the 7-day average leaves out a day missed for a compulsory item, as the family page's week does,
-- so an own MUST left and a prayer left read the same. Days missed for being under the standard or overdue still count.
select pg_temp.af_patch('public.admin_members(uuid, boolean)',
$o$            select floor(avg(dr.pct) filter (where dr.status in ('perfect', 'met', 'missed')))::int as avg7,$o$,
$n$            select floor(avg(dr.pct) filter (where dr.status in ('perfect', 'met')
                                               or (dr.status = 'missed' and not private.compulsory_left(dr))))::int as avg7,   -- ADMIN-FORM$n$);

-- The helper goes, so a later update in the same session can make its own.
drop function pg_temp.af_patch(regprocedure, text, text);
