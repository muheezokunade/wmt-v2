-- UNDO-TELLS-BUDDY (#830, 23 Dec, found in the ten-day run): when an admin undoes a missed day, the buddy's voice note for it
-- is cancelled, but nobody told the buddy. That morning they had been told that ticking is paused and to send it.
--
-- * One notice for each buddy, however many days came undone together (a day closed before 20270222610000 can hold a note
--   of its own), and only if a note of theirs was still owed and is now
--   cancelled. Not to someone who had sent it, or whom an admin had already told it was cleared.
-- * The title is Clear's, with the day in it, where a phone doesn't cut it off. The line under it says whose day it was for,
--   never "anything": a buddy can have missed the same day themselves, and what they owe for their own day stands.
-- * It isn't urgent, so at night it waits for the morning.
-- * Clear says the same to a buddy. It said "You no longer owe anything for the missed day on Tue 22 Dec" to them too, which
--   isn't true for a buddy who missed that Tuesday as well. The member's own notice from Clear stays as it was.
-- Patched in place, so what other updates changed in the two functions stays. If the text isn't as expected, this stops.
create function pg_temp.swap(p_def text, p_old text, p_new text) returns text language plpgsql as $$
begin
  if (length(p_def) - length(replace(p_def, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'UNDO-TELLS-BUDDY: a function has changed; update this migration (%)', left(p_old, 60);
  end if;
  return replace(p_def, p_old, p_new);
end $$;

do $do$
declare
  def text := pg_get_functiondef('public.undo_missed_day(uuid, uuid, date, text)'::regprocedure);
begin
  def := pg_temp.swap(def, $o$  v_kept date[];
begin
$o$, $n$  v_kept date[];
  v_owed uuid[];
begin
$n$);
  def := pg_temp.swap(def, $o$  v_kept := private.undo_day(p_space, p_user, p_day, v_reason, v_admin, v_batch, false);
$o$, $n$  -- UNDO-TELLS-BUDDY: the buddy notes nobody had sent yet, for this day and the ones that may come undone with it.
  select coalesce(array_agg(i.id), '{}') into v_owed from public.miss_items i
   where i.space_id = p_space and i.day >= p_day and i.kind = 'buddy_note' and i.status = 'open';

  v_kept := private.undo_day(p_space, p_user, p_day, v_reason, v_admin, v_batch, false);
$n$);
  def := pg_temp.swap(def, $o$            where u.space_id = p_space and u.batch = v_batch group by u.user_id) d;
$o$, $n$            where u.space_id = p_space and u.batch = v_batch group by u.user_id) d;

  -- UNDO-TELLS-BUDDY: and whoever still owed a voice note for one of those days.
  perform private.queue_notification(p_space, d.owner_id, 'system',
            case when d.n = 1 then 'Voice note cleared for ' || to_char(d.first_day, 'Dy FMDD Mon') else d.n || ' voice notes cleared' end,
            case when d.n = 1 then 'You no longer owe it. It was for your buddy''s missed day.'
                 else 'You no longer owe them. They were for missed days from ' || to_char(d.first_day, 'Dy FMDD Mon') || '.' end,
            '/today', 'miss-undone-note:' || v_batch || ':' || d.owner_id)
     from (select i.owner_id, count(*) as n, min(i.day) as first_day
             from public.miss_items i
            where i.id = any (v_owed) and i.status = 'void' and i.submitted_at is null
            group by i.owner_id) d;
$n$);
  execute def;

  def := pg_get_functiondef('public.clear_missed_items(uuid, uuid, date, uuid[])'::regprocedure);
  def := pg_temp.swap(def, $o$case when v_left is null then 'Cleared by an admin' else$o$,
                           $n$case when v_left is null and v_person = p_member then 'Cleared by an admin' else$n$);
  def := pg_temp.swap(def, $o$              coalesce(left(v_left, 200), 'You no longer owe anything$o$,
                           $n$              coalesce(left(v_left, 200), case when v_person <> p_member then 'You no longer owe it. It was for your buddy''s missed day.' end, 'You no longer owe anything$n$);
  execute def;
end $do$;
drop function pg_temp.swap(text, text, text);
