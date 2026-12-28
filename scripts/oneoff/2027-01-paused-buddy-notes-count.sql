-- PAUSED-BY-ACTIONS: how many open buddy notes are owed by someone who was paused all day on the day each is due, by an
-- admin's pause or by every action of theirs (private.prayers_paused, 897000). Read-only, counts only: no names, no ids.
-- Works before and after 20270222998100 (it doesn't need the update). Run with psql -f, or through go-live's oneoff.
begin transaction read only;
select count(*)                                                         as open_notes_owner_paused,
       count(*) filter (where i.due_at <= now())                        as overdue_now,
       count(*) filter (where z.full_pause)                             as by_admin_pause,
       count(*) filter (where not z.full_pause)                         as by_every_action_paused,
       count(distinct i.owner_id)                                       as owners
  from public.miss_items i
 cross join lateral (select exists (select 1 from public.pauses p
                                     where p.space_id = i.space_id and p.user_id = i.owner_id and p.cancelled_at is null
                                       and i.day + 1 between p.start_day and p.end_day) as full_pause) z
 where i.kind = 'buddy_note' and i.status = 'open'
   and i.submitted_at is null and i.bailed_at is null and i.confirmed_at is null
   and (z.full_pause or private.prayers_paused(i.space_id, i.owner_id, i.day + 1));
rollback;
