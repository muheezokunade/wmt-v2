-- Undo SALAH-ALERT-PAUSED (20270222997810) by itself: everyone's salah alert says "Tick it when you've prayed." again.
-- Run as one transaction. It stops, changing nothing, if a later update has changed the function since.
begin;

do $$
declare
  f constant regprocedure := 'public.claim_notification_batch(integer, boolean)'::regprocedure;
  v_new text := pg_get_functiondef(f);
  v_edits constant text[] := array[
$n$      if exists (select 1 from private.overdue_items(n.space_id, n.user_id, v_now)) then   -- SALAH-ALERT-PAUSED
        n.body := 'It’s time to pray.';
      end if;
$n$, '',
$n$, body = n.body   -- SALAH-ALERT-PAUSED
$n$, E'\n'];
begin
  for i in 1 .. array_length(v_edits, 1) / 2 loop
    if (length(v_new) - length(replace(v_new, v_edits[2 * i - 1], ''))) / length(v_edits[2 * i - 1]) <> 1 then
      raise exception 'undo SALAH-ALERT-PAUSED: claim_notification_batch has changed since (edit %); undo it by hand', i;
    end if;
    v_new := replace(v_new, v_edits[2 * i - 1], v_edits[2 * i]);
  end loop;
  execute v_new;
end $$;

commit;
