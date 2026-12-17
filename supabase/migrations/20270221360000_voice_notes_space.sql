-- Voice notes, Muheez's answer of 16 Dec (#27): the notes a missed day asks for (the member's own
-- reflection and the buddy's note) can be played by every member of the Space they were recorded in.
--   * Going forward only. `visibility` says it on each file; every file there is now, and anything the
--     move from the old app adds, is 'private' and stays with who could play it before.
--   * 'space' is asked for by the recorder that says "Everyone in WMT can hear this." A phone still on
--     the older version doesn't say it, so it doesn't ask, and its notes stay private.
--   * Only those two kinds can be 'space'. A rant's voice note already plays to whoever can see the
--     post, through the post: opening its row would show who wrote an anonymous rant.
-- The rest is unchanged: 90 days, owners and admins, a member's own files.
alter table public.files
  add column visibility text not null default 'private' check (visibility in ('private', 'space')),
  add constraint files_space_kinds check (visibility = 'private' or kind in ('reflection_note', 'buddy_note'));

-- Set when it's uploaded, never changed after.
grant insert (visibility) on public.files to authenticated;

-- An additional policy, so the existing ones stand as they are.
create policy files_select_space_voice on public.files for select to authenticated using (
  visibility = 'space' and kind in ('reflection_note', 'buddy_note') and private.is_member(space_id)
);
