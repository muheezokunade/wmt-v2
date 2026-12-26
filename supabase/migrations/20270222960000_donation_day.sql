-- Renumbered from 20270222900000 to 20270222960000 (Reviewer, #830 25 Dec 15:41): it applies after 890000, 891000 and 920000 to 950000, as production gets them.
-- DONATION-DAY (Muheez's yes, #830 25 Dec 12:01): a finished day stays good even if that night's donation proof isn't in;
-- ticking pauses from the next day.
--
-- A donation is due at 11pm on the third day after the missed day: the same minute that day locks. The close asked what was
-- overdue *at* the lock, and an item due at that minute counted, so a day ticked in full before 11pm closed as missed (the
-- newcomers' rehearsal, #830 11:40: Tue 5 January, 7 of 7 by 9pm, closed missed). Now an item is overdue only after its
-- deadline, as 880000 makes the membership fee: the close at that minute counts the day by its ticks, and from the next
-- minute ticking pauses, so the next day is the first blocked one. One line, in the one place that says what is overdue.
-- Voice notes keep their rule (overdue at 9am sharp): their deadline isn't a lock.

drop function if exists pg_temp.patch(regprocedure, text, text);
drop function if exists pg_temp.patch(regprocedure, text, text, integer);
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'DONATION-DAY: % has changed; update this migration', p_fn using errcode = 'P0001';
  end if;
  execute replace(def, p_old, p_new);
end $$;

select pg_temp.patch('private.overdue_items(uuid,uuid,timestamp with time zone)'::regprocedure,
$o$                    order by q.moved_at limit 1), i.due_at) <= p_at$o$,
$n$                    order by q.moved_at limit 1), i.due_at) < p_at + case when i.kind = 'donation' then interval '0' else interval '1 microsecond' end
     -- DONATION-DAY: a donation is overdue after its deadline, not at it (it falls on a lock); a voice note, at its 9am as before$n$);
drop function pg_temp.patch(regprocedure, text, text);
