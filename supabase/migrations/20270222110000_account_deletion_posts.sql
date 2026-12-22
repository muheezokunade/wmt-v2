-- Deleting an account must work for someone who posted in their family.
-- Two rules on family_posts stopped it: a post must have an author, but deleting the author emptied author_id; and a
-- post needs words or a voice note, but deleting the voice note emptied voice_file_id. Either one failed the deletion.
-- "Delete my account" says the member's posts go, as their Community posts already do.

alter table public.family_posts
  drop constraint family_posts_author_id_fkey,
  add constraint family_posts_author_id_fkey foreign key (author_id) references public.profiles (id) on delete cascade;

-- Called by the account-deletion job once the file is gone from storage. A post that was only this voice note goes too.
create or replace function private.forget_file(p_file uuid)
returns void
language sql
set search_path = ''
as $$
  delete from public.family_posts where voice_file_id = p_file and btrim(body) = '';
  delete from public.files where id = p_file
$$;
revoke execute on function private.forget_file(uuid) from public, anon, authenticated;
