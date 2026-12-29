-- Undo ENDED-NEXT-MORNING (20270222997950) by itself: "Your 10 days have ended" goes out at the lock again.
-- A notice already waiting for the morning still comes then. Run as one transaction. It stops, changing nothing, if a later
-- update has changed the function since.
begin;

do $$
declare
  v_old text := pg_get_functiondef('private.trial_payments()'::regprocedure);
  v_added constant text := $n$      update public.notifications n set send_after = private.first_morning_after(s.space_id, s.user_id, s.trial_ends_at)   -- ENDED-NEXT-MORNING
       where n.space_id = s.space_id and n.user_id = s.user_id and n.dedupe_key = 'trial-ended:' || s.id;
$n$;
begin
  if (length(v_old) - length(replace(v_old, v_added, ''))) / length(v_added) <> 1 then
    raise exception 'undo ENDED-NEXT-MORNING: private.trial_payments() has changed since; undo it by hand';
  end if;
  execute replace(v_old, v_added, '');
end $$;

drop trigger subscriptions_drop_ended_notice on public.subscriptions;
drop function private.drop_waiting_ended_notice();
drop function private.first_morning_after(uuid, uuid, timestamptz);

commit;
