-- ADMIN-FORM undo (20270222997590), by itself. Staging first; production only with Muheez. Run it before MOVED-NOT-LATE's
-- and LATE-FAST's undos (it would still apply after them: its lines are its own). The admins' pages show a compulsory miss as a
-- MUST with its % and list again, as under 997500 alone. A second run refuses ("found 0 times").
begin;

create function pg_temp.af_unpatch(p_fn regprocedure, p_new text, p_old text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_new, ''))) / greatest(length(p_new), 1);
begin
  if v_n <> 1 then
    raise exception 'ADMIN-FORM undo: % has changed (found % times): %', p_fn, v_n, left(p_new, 80);
  end if;
  execute replace(v_def, p_new, p_old);
end;
$$;

select pg_temp.af_unpatch('public.admin_members(uuid, boolean)',
$n$            select floor(avg(dr.pct) filter (where dr.status in ('perfect', 'met')
                                               or (dr.status = 'missed' and not private.compulsory_left(dr))))::int as avg7,   -- ADMIN-FORM$n$,
$o$            select floor(avg(dr.pct) filter (where dr.status in ('perfect', 'met', 'missed')))::int as avg7,$o$);

select pg_temp.af_unpatch('public.missed_day_page(uuid, date, uuid)',
$n$  -- PRAYERS-APART: a day missed for a compulsory item (an own MUST or a prayer), one form, with no %, counts or list.
  if private.compulsory_left(r) then
    v_page := (v_page - 'pct' - 'done' - 'total' - 'tasks') || jsonb_build_object('reason', 'compulsory');
  end if;

  -- An admin looked at a member's day: who, whose and which day. Never which actions.$n$,
$o$  -- An admin looked at a member's day: who, whose and which day. Never which actions.$o$);

select pg_temp.af_unpatch('public.missed_days_for_admin(uuid)',
$n$                 'day', r.day,
                 'pct', case when private.compulsory_left(r) then null else r.pct end,   -- PRAYERS-APART
                 'blocked', r.blocked,
                 'must_missed', case when private.compulsory_left(r) then null else r.must_missed end,
                 'reason', case when private.compulsory_left(r) then 'compulsory' else private.missed_reason(r) end,$n$,
$o$                 'day', r.day, 'pct', r.pct, 'blocked', r.blocked, 'must_missed', r.must_missed, 'reason', private.missed_reason(r),$o$);

drop function pg_temp.af_unpatch(regprocedure, text, text);

commit;
