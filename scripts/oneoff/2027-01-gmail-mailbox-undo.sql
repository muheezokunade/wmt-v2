-- Undo SIGNUP-NEXT's mailbox matching (20270223022000). Run as one transaction. join_open_season and fill_from_place go
-- back to matching the exact spelling, as 20270222160000 and 20270222350000 left them, and private.mailbox goes. No row is
-- touched: memberships made meanwhile stay as they are.
-- If the second step (20270223023000_mailbox_lookups) is in, run its undo, scripts/oneoff/2027-01-mailbox-lookups-undo.sql,
-- FIRST: it uses private.mailbox too, and this script drops it. This script stops if it finds that step still in.
begin;
do $$ begin
  if to_regprocedure('private.place_matches(text,text)') is not null then
    raise exception 'Run scripts/oneoff/2027-01-mailbox-lookups-undo.sql first: 20270223023000 still uses private.mailbox';
  end if;
end $$;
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

  -- Her place on the Join page, for the email she signed in with: it holds the WhatsApp number her family uses.
  select lower(btrim(email)) into v_email from auth.users where id = v_user;
  perform private.join_membership(v_space, v_user, 'member',
    jsonb_build_object('via', 'season', 'season', p_season), p_friend,
    case when not exists (select 1 from public.website_registrations r
                           where r.space_id = v_space and r.season = p_season and r.email = v_email) then 'place_needed' end);
  return v_space;
end;
$$;
revoke execute on function public.join_open_season(text, text) from public, anon;
grant execute on function public.join_open_season(text, text) to authenticated;
do $$
declare
  v_old text := pg_get_functiondef('private.fill_from_place(uuid, uuid)'::regprocedure);
  v_mark text := 'join auth.users u on private.mailbox(r.email) = private.mailbox(u.email) and u.email_confirmed_at is not null';
begin
  if position(v_mark in v_old) = 0 then raise exception 'SIGNUP-NEXT undo: fill_from_place has changed; update this file'; end if;
  execute replace(v_old, v_mark, 'join auth.users u on r.email = lower(btrim(u.email)) and u.email_confirmed_at is not null');
end $$;
drop function private.mailbox(text);
commit;
