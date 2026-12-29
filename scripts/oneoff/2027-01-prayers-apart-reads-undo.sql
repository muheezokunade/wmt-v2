-- PRAYERS-APART part 2 undo (20270222997900), by itself, before 997500's undo if both go. Staging first; production only
-- with Muheez. Members read pct and must_missed from day_results again, and the admins' pages show a compulsory miss as a
-- MUST with its % and list, as under 997500 alone.
begin;

create function pg_temp.pa_unpatch(p_fn regprocedure, p_new text, p_old text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_new, ''))) / greatest(length(p_new), 1);
begin
  if v_n <> 1 then
    raise exception 'PRAYERS-APART part 2 undo: % has changed (found % times): %', p_fn, v_n, left(p_new, 80);
  end if;
  execute replace(v_def, p_new, p_old);
end;
$$;

select pg_temp.pa_unpatch('public.missed_day_page(uuid, date, uuid)',
$n$  -- PRAYERS-APART: a day missed for a compulsory item (an own MUST or a prayer), one form, with no %, counts or list.
  if private.compulsory_left(r) then
    v_page := (v_page - 'pct' - 'done' - 'total' - 'tasks') || jsonb_build_object('reason', 'compulsory');
  end if;

  -- An admin looked at a member's day: who, whose and which day. Never which actions.$n$,
$o$  -- An admin looked at a member's day: who, whose and which day. Never which actions.$o$);

select pg_temp.pa_unpatch('public.missed_days_for_admin(uuid)',
$n$                 'day', r.day,
                 'pct', case when private.compulsory_left(r) then null else r.pct end,   -- PRAYERS-APART
                 'blocked', r.blocked,
                 'must_missed', case when private.compulsory_left(r) then null else r.must_missed end,
                 'reason', case when private.compulsory_left(r) then 'compulsory' else private.missed_reason(r) end,$n$,
$o$                 'day', r.day, 'pct', r.pct, 'blocked', r.blocked, 'must_missed', r.must_missed, 'reason', private.missed_reason(r),$o$);

grant select (pct, must_missed) on public.day_results to authenticated;

commit;
