-- SIGNUP-NEXT, second step (Reviewer, #830 29 Dec 14:04): the admins' lists and the WhatsApp-number lookups find a saved place
-- by mailbox, as joining does since 20270223022000. Someone who saved their place as john.doe@gmail.com and signed in as
-- johndoe@gmail.com now shows as joined on Sign-ups, and their family sees the number they gave.
--   * private.place_matches(place email, account email): the same spelling, as before; or the same mailbox when only one
--     account has that mailbox. A number must never show on two people, so when two accounts share a mailbox only the exact
--     spelling matches.
--   * Patched in place, so the waiting updates that change these functions keep their parts (998200 changes admin_members):
--       admin_season_signups (Sign-ups: who has joined, and who joined without a place), member_whatsapp, admin_members.
-- Not changed: deleting an account (private.delete_sign_ups) still deletes only the exact spelling's place. Widening what is
-- deleted is for Muheez to agree first. Nothing is stored or changed in any row. Undo: scripts/oneoff/2027-01-mailbox-lookups-undo.sql.

create function private.place_matches(p_place text, p_account text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select lower(btrim(p_place)) = lower(btrim(p_account))
      or (private.mailbox(p_place) = private.mailbox(p_account)
          and (select count(*) from auth.users x where private.mailbox(x.email) = private.mailbox(p_place)) = 1)
$$;
revoke all on function private.place_matches(text, text) from public, anon, authenticated;

do $$
declare
  edits constant text[][] := array[
    array['public.admin_season_signups(uuid)', 'here.email = r.email', 'private.place_matches(r.email, here.email)', '1'],
    array['public.admin_season_signups(uuid)', 'r.email = h.email', 'private.place_matches(r.email, h.email)', '2'],
    array['public.member_whatsapp(uuid, uuid)', 'lower(u.email) = lower(r.email)', 'private.place_matches(r.email, u.email)', '1'],
    array['public.admin_members(uuid, boolean)', 'lower(r.email) = lower(u.email)', 'private.place_matches(r.email, u.email)', '1']
  ];
  e text[];
  v_old text;
begin
  foreach e slice 1 in array edits loop
    v_old := pg_get_functiondef(e[1]::regprocedure);
    if (length(v_old) - length(replace(v_old, e[2], ''))) / length(e[2]) <> e[4]::int then
      raise exception 'SIGNUP-NEXT: % has changed (% times "%"); update this migration', e[1],
        (length(v_old) - length(replace(v_old, e[2], ''))) / length(e[2]), e[2];
    end if;
    execute replace(v_old, e[2], e[3]);
  end loop;
end $$;
