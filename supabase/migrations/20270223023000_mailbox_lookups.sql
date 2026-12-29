-- SIGNUP-NEXT, second step (Reviewer, #830 29 Dec 14:04): the admins' lists and the WhatsApp-number lookups find a saved place
-- by mailbox, as joining does since 20270223022000. Someone who saved their place as john.doe@gmail.com and signed in as
-- johndoe@gmail.com now shows as joined on Sign-ups, and their family sees the number they gave.
--   * private.place_matches(place email, account email): the same spelling, as before; or the same mailbox when only one
--     account has that mailbox. A number must never show on two people, so when two accounts share a mailbox only the exact
--     spelling matches.
--   * Patched in place, so the waiting updates that change these functions keep their parts (998200 changes admin_members):
--       admin_season_signups (Sign-ups: who has joined, and who joined without a place), member_whatsapp, admin_members.
--   * Speed (Reviewer, #830 15:11): every match pairs rows by private.mailbox first, so only pairs that already share a
--     mailbox reach place_matches; place_matches answers the exact spelling with no lookup and counts a Gmail mailbox with
--     built-in functions; Sign-ups works out each account's mailbox and how many accounts share it once per call; and a
--     (space_id, private.mailbox(email)) index serves the lookups for one person. Timed locally with made-up rows (1,000
--     accounts in one space, 1,500 places, 166 of them saved with dots), two runs each:
--       admin_members          main 198–223 ms   first version 58–70 s   this 313–342 ms
--       admin_season_signups   main  68 ms       first version 55–57 s   this  87–91 ms
--       member_whatsapp        main 1.2–1.9 ms   first version 81 ms     this 1.9–3.0 ms
--     The first version and this one give the same answers on those rows (md5 of all three functions' output).
-- Not changed: deleting an account (private.delete_sign_ups) still deletes only the exact spelling's place. Widening what is
-- deleted is for Muheez to agree first. Nothing is stored or changed in any row. Undo: scripts/oneoff/2027-01-mailbox-lookups-undo.sql.

create function private.place_matches(p_place text, p_account text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- The exact spelling first, with no lookup; another spelling of the same mailbox only when no other account has it.
  -- Callers put private.mailbox(place) = private.mailbox(account) before this, so the database pairs rows by mailbox (a
  -- hash join or the index below) and only pairs that already match reach this function.
  select case
    when lower(btrim(p_place)) = lower(btrim(p_account)) then true
    when private.mailbox(p_place) <> private.mailbox(p_account) then false
    -- Two spellings of one mailbox happen only at Gmail, so this counts the accounts whose address is that Gmail mailbox,
    -- written with built-in functions: private.mailbox on every account took about 4 ms a call.
    else (select count(*) from auth.users x
           where pg_catalog.split_part(pg_catalog.lower(pg_catalog.btrim(x.email)), '@', 2) in ('gmail.com', 'googlemail.com')
             and pg_catalog.replace(pg_catalog.split_part(pg_catalog.lower(pg_catalog.btrim(x.email)), '@', 1), '.', '')
                 = (select pg_catalog.split_part(private.mailbox(p_place), '@', 1))) = 1
  end
$$;
revoke all on function private.place_matches(text, text) from public, anon, authenticated;

-- The lookups by one person (admin_members, member_whatsapp) find her places through this, as the exact spelling uses
-- website_registrations_space_email_lower today.
create index website_registrations_space_mailbox on public.website_registrations (space_id, private.mailbox(email));
-- The index runs private.mailbox on every insert and update, as whoever saves the row. service_role may save places
-- directly (a script or a Worker), so it may run it too (Reviewer, #830 16:12). It only reshapes text: nothing is read.
grant execute on function private.mailbox(text) to service_role;

do $$
declare
  edits constant text[][] := array[
    -- Sign-ups: each account's mailbox, and how many accounts share it, once per call; then the places paired by mailbox.
    -- The same rule as place_matches, worked out once for the list instead of once for each place.
    array['public.admin_season_signups(uuid)', E'from auth.users u\n', E'from (select u0.*, count(*) over (partition by private.mailbox(u0.email)) as sharing from auth.users u0) u\n', '1'],
    array['public.admin_season_signups(uuid)', 'select u.id, lower(u.email) as email,', 'select u.id, lower(u.email) as email, private.mailbox(u.email) as mailbox, u.sharing,', '1'],
    array['public.admin_season_signups(uuid)', 'select a.id, a.email,', 'select a.id, a.email, a.mailbox, a.sharing,', '1'],
    array['public.admin_season_signups(uuid)', 'here.email = r.email', 'here.mailbox = (select private.mailbox(r.email)) and (lower(btrim(r.email)) = btrim(here.email) or here.sharing = 1)', '1'],
    array['public.admin_season_signups(uuid)', 'r.email = h.email', 'private.mailbox(r.email) = h.mailbox and (lower(btrim(r.email)) = btrim(h.email) or h.sharing = 1)', '2'],
    array['public.member_whatsapp(uuid, uuid)', 'lower(u.email) = lower(r.email)', 'private.mailbox(r.email) = private.mailbox(u.email) and private.place_matches(r.email, u.email)', '1'],
    array['public.admin_members(uuid, boolean)', 'lower(r.email) = lower(u.email)', 'private.mailbox(r.email) = private.mailbox(u.email) and private.place_matches(r.email, u.email)', '1']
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
