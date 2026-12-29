-- SIGNUP-NEXT, third step (Reviewer, #830 29 Dec 15:11): deleting an account finds the same Gmail mailbox too. Someone who
-- asks us to delete everything means the number they saved as john.doe@gmail.com as well, if their account is
-- johndoe@gmail.com. private.delete_sign_ups deletes, as well as the exact spelling as before, the 2027 places and the event
-- registrations saved under another spelling of the same mailbox, with the same rule as 20270223023000: only when no other
-- account has that mailbox (private.place_matches). Patched in place, checking each text is there once.
-- IT WIDENS WHAT IS DELETED: it stays off main until Muheez says yes to it by name.
-- Needs 20270223022000 (private.mailbox) and 20270223023000 (private.place_matches). Nothing is changed in any row until
-- an account is deleted. Undo: scripts/oneoff/2027-01-delete-by-mailbox-undo.sql, before the other two undos.

do $$
declare
  edits constant text[][] := array[
    array['delete from public.website_registrations where lower(btrim(email)) = v_email;',
          'delete from public.website_registrations where lower(btrim(email)) = v_email or (private.mailbox(email) = private.mailbox(v_email) and private.place_matches(email, v_email));'],
    array['delete from public.event_registrations where email = v_email;',
          'delete from public.event_registrations where email = v_email or (private.mailbox(email) = private.mailbox(v_email) and private.place_matches(email, v_email));']
  ];
  e text[];
  v_old text := pg_get_functiondef('private.delete_sign_ups(uuid)'::regprocedure);
begin
  foreach e slice 1 in array edits loop
    if (length(v_old) - length(replace(v_old, e[1], ''))) / length(e[1]) <> 1 then
      raise exception 'SIGNUP-NEXT: private.delete_sign_ups has changed ("%"); update this migration', e[1];
    end if;
    v_old := replace(v_old, e[1], e[2]);
  end loop;
  execute v_old;
end $$;
