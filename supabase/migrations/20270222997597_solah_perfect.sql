-- SOLAH-PERFECT (Reviewer for Muheez, 2 January 2027): while space_settings.prayers_compulsory is false, a prayer left
-- unticked counts against nobody. Two lines of PRAYERS-APART (20270222997500) still did:
-- * private.prayers_apart_judge: with every own action done, the day was "met" and not "perfect" unless all five were ticked.
--   Now it's perfect, as Today already shows it. `compulsory` is the setting and not the prayers' first day, so that first
--   day stays perfect as before. A day with no own actions is still decided by the prayers: all five perfect, some met, none
--   no_tasks. With the setting on, nothing changes.
-- * private.queue_due_notifications: "Your five prayers stand on their own now. Tick all five." (and the start date's own) isn't
--   sent while the setting is off, and nobody is marked as told. The morning plan then goes out by itself, as on any day.
-- Nothing is recounted: a day already closed changes only if it's closed again (a late tick, or close_member_day).
-- No table, grant or signature changes. Each text is checked to appear exactly once; the helper is dropped at the end.
-- Undo by itself: scripts/oneoff/2027-01-solah-perfect-undo.sql, before PRAYERS-APART's undo.

create function pg_temp.sp_patch(p_fn regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
begin
  if v_n <> 1 then
    raise exception 'SOLAH-PERFECT: % has changed (found % times): %', p_fn, v_n, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

select pg_temp.sp_patch('private.prayers_apart_judge(uuid, uuid, date, boolean)',
$o$    when c.own_done = c.own_total and (c.prayers_done = c.due or c.first_day) then 'perfect'   -- FIRST-PRAYERS: as before$o$,
$n$    when c.own_done = c.own_total and (c.prayers_done = c.due or not c.compulsory) then 'perfect'   -- SOLAH-PERFECT (the first day too)$n$);

select pg_temp.sp_patch('private.queue_due_notifications()',
$o$        if private.prayers_apart_before(m.space_id, m.user_id, v_tz) then$o$,
$n$        if (select s.prayers_compulsory from public.space_settings s where s.space_id = m.space_id)   -- SOLAH-PERFECT: it says "Tick all five"
           and private.prayers_apart_before(m.space_id, m.user_id, v_tz) then$n$);

drop function pg_temp.sp_patch(regprocedure, text, text);
