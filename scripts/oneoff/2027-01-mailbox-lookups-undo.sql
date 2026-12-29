-- Undo SIGNUP-NEXT's second step (20270223023000). Run as one transaction. The three functions go back to matching the exact
-- spelling, as they were, and private.place_matches goes. No row is touched. Run before the undo of 20270223022000.
begin;
do $$ begin
  if position('place_matches' in pg_get_functiondef('private.delete_sign_ups(uuid)'::regprocedure)) > 0 then
    raise exception 'Run scripts/oneoff/2027-01-delete-by-mailbox-undo.sql first: 20270223024000 still uses place_matches';
  end if;
end $$;
do $$
declare
  edits constant text[][] := array[
    array['public.admin_season_signups(uuid)', 'here.mailbox = (select private.mailbox(r.email)) and (lower(btrim(r.email)) = btrim(here.email) or here.sharing = 1)', 'here.email = r.email'],
    array['public.admin_season_signups(uuid)', 'private.mailbox(r.email) = h.mailbox and (lower(btrim(r.email)) = btrim(h.email) or h.sharing = 1)', 'r.email = h.email'],
    array['public.admin_season_signups(uuid)', 'select a.id, a.email, a.mailbox, a.sharing,', 'select a.id, a.email,'],
    array['public.admin_season_signups(uuid)', 'select u.id, lower(u.email) as email, private.mailbox(u.email) as mailbox, u.sharing,', 'select u.id, lower(u.email) as email,'],
    array['public.admin_season_signups(uuid)', E'from (select u0.*, count(*) over (partition by private.mailbox(u0.email)) as sharing from auth.users u0) u\n', E'from auth.users u\n'],
    array['public.member_whatsapp(uuid, uuid)', 'private.mailbox(r.email) = private.mailbox(u.email) and private.place_matches(r.email, u.email)', 'lower(u.email) = lower(r.email)'],
    array['public.admin_members(uuid, boolean)', 'private.mailbox(r.email) = private.mailbox(u.email) and private.place_matches(r.email, u.email)', 'lower(r.email) = lower(u.email)']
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
drop index public.website_registrations_space_mailbox;
revoke execute on function private.mailbox(text) from service_role;
drop function private.place_matches(text, text);
commit;
