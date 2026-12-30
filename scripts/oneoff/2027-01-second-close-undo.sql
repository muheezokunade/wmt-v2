-- SECOND-CLOSE (#1064, 20270222997650): undo. Puts save_journal_entry back as 20270107090000_journal_sharing.sql left it: a
-- second save replaces every answer again. Entries stay as they are. The newer app keeps working: what it sends besides is ignored. Running it
-- twice changes nothing more. Run as postgres:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f scripts/oneoff/2027-01-second-close-undo.sql
create or replace function public.save_journal_entry(p jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_space uuid := nullif(p ->> 'space_id', '')::uuid;
  v_day date := (p ->> 'day')::date;
  v_today date;
  v_file uuid := nullif(p ->> 'voice_file_id', '')::uuid;
  v_share text[];
begin
  if v_user is null or v_space is null or not private.is_member(v_space) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  v_today := (private.rules_now() at time zone private.member_time_zone(v_space, v_user))::date;
  if v_day is null or v_day > v_today or v_day < v_today - 14 then
    raise exception 'day_out_of_range' using errcode = 'P0001';
  end if;
  if v_file is not null and not exists (select 1 from public.files where id = v_file and owner_id = v_user
                                         and space_id = v_space and kind = 'journal_note') then
    raise exception 'wrong_file' using errcode = 'P0001';
  end if;
  v_share := case
    when jsonb_typeof(p -> 'share_with') = 'array'
      then array(select distinct x from jsonb_array_elements_text(p -> 'share_with') x
                  where x in ('family', 'buddy', 'mentor') order by x)
    when coalesce((p ->> 'share_with_family')::boolean, false) then array['family']
    else '{}'::text[] end;

  insert into public.journal_entries as j (space_id, user_id, day, mood, gratitude, reflection, voice_file_id, prompt,
                                           share_with_family, share_with, client_id)
  values (v_space, v_user, v_day, nullif(p ->> 'mood', '')::smallint, nullif(btrim(p ->> 'gratitude'), ''),
          nullif(btrim(p ->> 'reflection'), ''), v_file, nullif(p ->> 'prompt', ''),
          'family' = any (v_share), v_share, (p ->> 'client_id')::uuid)
  on conflict (space_id, user_id, day) do update
    set mood = excluded.mood, gratitude = excluded.gratitude, reflection = excluded.reflection,
        voice_file_id = coalesce(excluded.voice_file_id, j.voice_file_id), prompt = excluded.prompt,
        share_with_family = excluded.share_with_family, share_with = excluded.share_with;
  return private.gratitude_streak(v_space, v_user);
end;
$$;
