-- M-12 (UX audit, 22 Dec): "Close my day" with nothing filled in saved an empty entry and gave 5 XP. The XP is now for
-- a day with something in it: how it was, a gratitude, a reflection, a voice note or a photo. Still once a day (the key
-- 'close:<day>' is unique). An entry saved empty earns it when something is added later. XP already given stays.
create function private.journal_has_answer(e public.journal_entries)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select e.mood is not null
      or nullif(btrim(e.gratitude), '') is not null
      or nullif(btrim(e.reflection), '') is not null
      or e.voice_file_id is not null
      or coalesce(cardinality(e.image_file_ids), 0) > 0
$$;
revoke execute on function private.journal_has_answer(public.journal_entries) from public, anon, authenticated;

create or replace function private.journal_xp()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.journal_has_answer(new) then return null; end if;
  -- An edit of an entry that already had something in it isn't a new day closed.
  if tg_op = 'UPDATE' and private.journal_has_answer(old) then return null; end if;
  perform private.award_xp(new.space_id, new.user_id, 'close_day', 'close:' || new.day, new.day);
  return null;
end;
$$;

drop trigger journal_entries_xp on public.journal_entries;
create trigger journal_entries_xp after insert or update on public.journal_entries
  for each row execute function private.journal_xp();
