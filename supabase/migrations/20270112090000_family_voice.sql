-- D-13 follow-up: voice notes in the family thread (07 C8: "a check-in thread"; voice is how
-- members talk in WMT). A post can carry a voice note (a post_voice_note file the member
-- uploaded through the files Worker), with or without words. Everyone in the family can play it
-- while they're in the family; owners and admins as for other posts' files (moderation).
--
-- Reading the file is a separate, additional policy on files, so it adds to the existing ones
-- (journal notes, missed-day items) without replacing them.

alter table public.family_posts add column voice_file_id uuid references public.files (id) on delete set null;
alter table public.family_posts drop constraint family_posts_body_check;
alter table public.family_posts add constraint family_posts_body_check
  check (char_length(body) <= 1000 and (char_length(btrim(body)) >= 1 or voice_file_id is not null));

-- Posts a voice note (and optional words) to the member's family thread.
create function public.post_family_voice(p_space uuid, p_file uuid, p_body text default '')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_family uuid;
  v_id uuid;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  v_family := private.current_family(v_user, p_space);
  if v_family is null then raise exception 'no_family' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.files where id = p_file and owner_id = v_user and space_id = p_space
                  and kind = 'post_voice_note') then
    raise exception 'wrong_file' using errcode = 'P0001';
  end if;
  insert into public.family_posts (space_id, family_id, author_id, kind, body, voice_file_id)
  values (p_space, v_family, v_user, 'text', left(btrim(coalesce(p_body, '')), 1000), p_file)
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.post_family_voice(uuid, uuid, text) from public, anon;
grant execute on function public.post_family_voice(uuid, uuid, text) to authenticated;

-- The family can play a voice note posted in their thread (while they share the family).
create policy files_select_family_voice on public.files for select to authenticated using (
  kind = 'post_voice_note' and exists (
    select 1 from public.family_posts fp
     where fp.voice_file_id = files.id and fp.author_id is not null and private.shares_family(fp.author_id))
);
