-- SOLAH-PERFECT undo (20270222997597), by itself. Staging first; production only with Muheez. Run it before PRAYERS-APART's undo
-- (2027-01-prayers-apart-undo.sql), which refuses while this is in. Days already closed as perfect stay so: nothing is
-- recounted. While the setting is off, a member not yet told gets "Your five prayers stand on their own now" again on their
-- next morning, for 90 days from the start date. A second run refuses ("found 0 times").
begin;

create function pg_temp.sp_unpatch(p_fn regprocedure, p_new text, p_old text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_new, ''))) / greatest(length(p_new), 1);
begin
  if v_n <> 1 then
    raise exception 'SOLAH-PERFECT undo: % has changed (found % times): %', p_fn, v_n, left(p_new, 80);
  end if;
  execute replace(v_def, p_new, p_old);
end;
$$;

select pg_temp.sp_unpatch('private.prayers_apart_judge(uuid, uuid, date, boolean)',
$n$    when c.own_done = c.own_total and (c.prayers_done = c.due or not c.compulsory) then 'perfect'   -- SOLAH-PERFECT (the first day too)$n$,
$o$    when c.own_done = c.own_total and (c.prayers_done = c.due or c.first_day) then 'perfect'   -- FIRST-PRAYERS: as before$o$);

select pg_temp.sp_unpatch('private.queue_due_notifications()',
$n$        if (select s.prayers_compulsory from public.space_settings s where s.space_id = m.space_id)   -- SOLAH-PERFECT: it says "Tick all five"
           and private.prayers_apart_before(m.space_id, m.user_id, v_tz) then$n$,
$o$        if private.prayers_apart_before(m.space_id, m.user_id, v_tz) then$o$);

drop function pg_temp.sp_unpatch(regprocedure, text, text);

commit;
