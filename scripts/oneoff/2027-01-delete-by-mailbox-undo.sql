-- Undo SIGNUP-NEXT's third step (20270223024000): deleting an account goes back to the exact spelling only. Run as one
-- transaction, BEFORE the undos of 20270223023000 and 20270223022000 (this function uses what they add). No row is touched.
begin;
do $$
declare
  edits constant text[][] := array[
    array['delete from public.website_registrations where lower(btrim(email)) = v_email or (private.mailbox(email) = private.mailbox(v_email) and private.place_matches(email, v_email));',
          'delete from public.website_registrations where lower(btrim(email)) = v_email;'],
    array['delete from public.event_registrations where email = v_email or (private.mailbox(email) = private.mailbox(v_email) and private.place_matches(email, v_email));',
          'delete from public.event_registrations where email = v_email;']
  ];
  e text[];
  v_old text := pg_get_functiondef('private.delete_sign_ups(uuid)'::regprocedure);
begin
  foreach e slice 1 in array edits loop
    if position(e[1] in v_old) = 0 then raise exception 'SIGNUP-NEXT undo: private.delete_sign_ups has changed; update this file'; end if;
    v_old := replace(v_old, e[1], e[2]);
  end loop;
  execute v_old;
end $$;
commit;
