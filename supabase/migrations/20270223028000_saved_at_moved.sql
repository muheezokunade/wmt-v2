-- SAVED-AT-MOVED (Reviewer, #830 29 Dec 17:06; after #989's 20270222997900, local until then): a missed day's own page
-- (public.missed_day_page) says "saved at {time}" for a done action that reached us more than 5 minutes after it was made.
-- The move copied old check-ins with synced_at the moment of the move, so on a moved member's day from before the move every
-- done action would say "saved at 23:00", the move's time: untrue. A tick that came over with the move now gives no
-- saved_at, found the way the Missed days page finds them since 20270222997580 (MOVED-NOT-LATE): it reached us at exactly
-- the member's moved_at (their first run of the move), or it has the move's own mutation id for an old check-in (a later
-- run; by the index that update made). A tick made in the app matches neither, so a real late save still shows.
--
-- Changed in place: each text checked to appear exactly once, so other updates' parts of the function stay.
-- Undo: scripts/oneoff/2027-01-saved-at-moved-undo.sql.

create function pg_temp.sm_patch(p_fn regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
begin
  if v_n <> 1 then
    raise exception 'SAVED-AT-MOVED: % has changed (found % times): %', p_fn, v_n, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

select pg_temp.sm_patch('public.missed_day_page(uuid, date, uuid)',
$o$    select k.id, k.title, k.must, k.anchor, k.at_time, k.builtin, d.ticked_at, d.synced_at, coalesce(d.done, false) as done,
$o$,
$n$    select k.id, k.title, k.must, k.anchor, k.at_time, k.builtin, d.ticked_at, d.synced_at, d.mutation_id, coalesce(d.done, false) as done,
$n$);
select pg_temp.sm_patch('public.missed_day_page(uuid, date, uuid)',
$o$           'saved_at', case when c.done and c.synced_at > c.ticked_at + interval '5 minutes' then c.synced_at end))
$o$,
$n$           -- SAVED-AT-MOVED: not for a tick that came over with the move (it reached us at the move, not saved late).
           'saved_at', case when c.done and c.synced_at > c.ticked_at + interval '5 minutes'
                             and not exists (select 1 from migration.id_map im
                                              where im.old_table = 'users' and im.new_id = v_user and im.moved_at = c.synced_at)
                             and not exists (select 1 from migration.old_checkins o
                                              where migration.stable_uuid('checkin:' || o.id) = c.mutation_id)
                            then c.synced_at end))
$n$);

drop function pg_temp.sm_patch(regprocedure, text, text);
