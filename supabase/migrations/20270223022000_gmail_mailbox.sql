-- SIGNUP-NEXT (Reviewer, #830 29 Dec 10:30): Gmail ignores the dots in an address, and googlemail.com is gmail.com. Someone
-- who saved a place as john.doe@gmail.com and signs in as johndoe@gmail.com (Google gives back the spelling the account was
-- made with) was told "No place is saved", and saving again made a second place.
--   * private.mailbox(email): one spelling for one mailbox, as the app's sameMailbox (src/lib/joinDirect.ts): lower case,
--     trimmed, and for gmail.com and googlemail.com the dots taken out of the name and the host made gmail.com. Every other
--     address is only lower-cased and trimmed. Nothing else (a "+tag" stays as it is).
--   * join_open_season finds the place by mailbox, not by spelling.
--   * Never two memberships for one mailbox. If another account with the same mailbox (another spelling, signed in with a
--     code) is in that group, the answer is the one its own spelling would get (Reviewer c844, 2):
--       - active: refused with 'other_account', and the app says to sign in with the email they joined with;
--       - switched off: 'deactivated'; removed: 'removed', as today;
--       - left: nothing refuses it, as rejoining after leaving is allowed today.
--     Someone already a member is still told 'already' first, so two accounts that are both members already change nothing.
--   * fill_from_place (JOIN-ANSWERS) finds the place by mailbox too, the newest first, so the welcome starts filled in.
--   * Not covered: an invite link goes through join_membership, which still matches by spelling, so an invited person who
--     signs in with another spelling of a member's mailbox could get a second membership. Rare, and an admin sent the
--     invite, so it is left as it is (Reviewer, #830 14:59, 2).
-- Nothing is stored or changed in any row. Undo: scripts/oneoff/2027-01-gmail-mailbox-undo.sql.

create function private.mailbox(p_email text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when split_part(lower(btrim(p_email)), '@', 2) in ('gmail.com', 'googlemail.com')
      then replace(split_part(lower(btrim(p_email)), '@', 1), '.', '') || '@gmail.com'
    else lower(btrim(p_email))
  end
$$;
revoke all on function private.mailbox(text) from public, anon, authenticated;

create or replace function public.join_open_season(p_season text, p_friend text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_space uuid;
  v_email text;
  v_box text;
  v_other text;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if exists (select 1 from public.profiles where id = v_user and deletion_requested_at is not null) then
    raise exception 'deletion_requested' using errcode = 'P0001';
  end if;
  -- The same rule as season_open and register_website_season: exactly one active group has the season open.
  select case when count(*) = 1 then min(sp.id::text)::uuid end into v_space
    from public.spaces sp join public.space_settings ss on ss.space_id = sp.id
   where sp.status = 'active' and p_season = any (ss.open_seasons);
  if v_space is null then raise exception 'season_unavailable' using errcode = '22023'; end if;

  -- Her place on the Join page, for the mailbox she signed in with: it holds the WhatsApp number her family uses.
  select lower(btrim(email)) into v_email from auth.users where id = v_user;
  v_box := private.mailbox(v_email);
  -- SIGNUP-NEXT: another account with this mailbox in the group, the strongest status first.
  select m.status into v_other
    from public.memberships m join auth.users u on u.id = m.user_id
   where m.space_id = v_space and m.user_id <> v_user and m.status <> 'left' and private.mailbox(u.email) = v_box
   order by case m.status when 'active' then 0 when 'removed' then 1 else 2 end
   limit 1;
  perform private.join_membership(v_space, v_user, 'member',
    jsonb_build_object('via', 'season', 'season', p_season), p_friend,
    case
      -- One membership for one mailbox, with the answer its own spelling would get. Someone already in the group is told
      -- 'already' before this is read.
      when v_other = 'active' then 'other_account'
      when v_other in ('removed', 'deactivated') then v_other
      when not exists (select 1 from public.website_registrations r
                        where r.space_id = v_space and r.season = p_season and private.mailbox(r.email) = v_box) then 'place_needed'
    end);
  return v_space;
end;
$$;
revoke execute on function public.join_open_season(text, text) from public, anon;
grant execute on function public.join_open_season(text, text) to authenticated;

-- JOIN-ANSWERS' lookup, by mailbox. Patched in place, so the rest of the function is untouched.
do $$
declare
  f regprocedure := 'private.fill_from_place(uuid, uuid)'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_mark text := 'join auth.users u on r.email = lower(btrim(u.email)) and u.email_confirmed_at is not null';
  v_new text;
begin
  v_new := replace(v_old, v_mark, 'join auth.users u on private.mailbox(r.email) = private.mailbox(u.email) and u.email_confirmed_at is not null');
  if v_new = v_old or (length(v_old) - length(replace(v_old, v_mark, ''))) / length(v_mark) <> 1 then
    raise exception 'SIGNUP-NEXT: private.fill_from_place has changed; update this migration';
  end if;
  execute v_new;
end $$;
