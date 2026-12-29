-- Undo SAVED-AT-MOVED (supabase/migrations/20270223028000_saved_at_moved.sql): the day's page says "saved at" for the move's
-- copies again. Both changes taken back in place, newest first, each text checked to appear exactly once; run a second time
-- it stops ("has changed (found 0 times)") and changes nothing. Afterwards the function is byte for byte as before. Run it
-- before MOVED-NOT-LATE's undo, whose index this uses. As postgres:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f scripts/oneoff/2027-01-saved-at-moved-undo.sql

create function pg_temp.sm_unpatch(p_fn regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
begin
  if v_n <> 1 then
    raise exception 'SAVED-AT-MOVED undo: % has changed (found % times): %', p_fn, v_n, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

select pg_temp.sm_unpatch('public.missed_day_page(uuid, date, uuid)',
$n$           -- SAVED-AT-MOVED: not for a tick that came over with the move (it reached us at the move, not saved late).
           'saved_at', case when c.done and c.synced_at > c.ticked_at + interval '5 minutes'
                             and not exists (select 1 from migration.id_map im
                                              where im.old_table = 'users' and im.new_id = v_user and im.moved_at = c.synced_at)
                             and not exists (select 1 from migration.old_checkins o
                                              where migration.stable_uuid('checkin:' || o.id) = c.mutation_id)
                            then c.synced_at end))
$n$,
$o$           'saved_at', case when c.done and c.synced_at > c.ticked_at + interval '5 minutes' then c.synced_at end))
$o$);
select pg_temp.sm_unpatch('public.missed_day_page(uuid, date, uuid)',
$n$    select k.id, k.title, k.must, k.anchor, k.at_time, k.builtin, d.ticked_at, d.synced_at, d.mutation_id, coalesce(d.done, false) as done,
$n$,
$o$    select k.id, k.title, k.must, k.anchor, k.at_time, k.builtin, d.ticked_at, d.synced_at, coalesce(d.done, false) as done,
$o$);

drop function pg_temp.sm_unpatch(regprocedure, text, text);
