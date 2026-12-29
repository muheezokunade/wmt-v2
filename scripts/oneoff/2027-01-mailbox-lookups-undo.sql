-- Undo SIGNUP-NEXT's second step (20270223023000). Run as one transaction. The three functions go back to matching the exact
-- spelling, as they were, and private.place_matches goes. No row is touched. Run before the undo of 20270223022000.
begin;
do $$
declare
  edits constant text[][] := array[
    array['public.admin_season_signups(uuid)', 'private.place_matches(r.email, here.email)', 'here.email = r.email'],
    array['public.admin_season_signups(uuid)', 'private.place_matches(r.email, h.email)', 'r.email = h.email'],
    array['public.member_whatsapp(uuid, uuid)', 'private.place_matches(r.email, u.email)', 'lower(u.email) = lower(r.email)'],
    array['public.admin_members(uuid, boolean)', 'private.place_matches(r.email, u.email)', 'lower(r.email) = lower(u.email)']
  ];
  e text[];
  v_old text;
begin
  foreach e slice 1 in array edits loop
    v_old := pg_get_functiondef(e[1]::regprocedure);
    if position(e[2] in v_old) = 0 then raise exception 'SIGNUP-NEXT undo: % has changed; update this file', e[1]; end if;
    execute replace(v_old, e[2], e[3]);
  end loop;
end $$;
drop function private.place_matches(text, text);
commit;
