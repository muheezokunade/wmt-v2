-- SECOND-CLOSE (#1064): closing the same day again never empties what was saved the first time.
--
-- The app now says which answers the member changed (`changed`), and which saved versions of the entry the form had shown them
-- (`seen`, client ids: every save leaves its own on the row). When the day already has an entry:
--   an answer they changed goes in; one they didn't change stays as it is here, even if the form showed an older one;
--   a blank answer empties the saved one only if they had this version in front of them;
--   a save by somebody who hadn't seen this version (no connection, or another phone since) can keep or narrow who sees the
--   entry, never widen it: it still holds words they weren't shown.
-- An app from before this sends neither: its blanks keep what is saved, and it can't widen the sharing of a saved entry.
-- Same function, same single argument, so its grants and owner stay. No table changes.
-- Undo: scripts/oneoff/2027-01-second-close-undo.sql.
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
  v_changed text[];
  v_seen text[] := '{}';
begin
  if v_user is null or v_space is null or not private.is_member(v_space) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  v_today := (private.rules_now() at time zone private.member_time_zone(v_space, v_user))::date;
  if v_day is null or v_day > v_today or v_day < v_today - 14 then
    raise exception 'day_out_of_range' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p -> 'changed') = 'array' then
    v_changed := array(select jsonb_array_elements_text(p -> 'changed'));
    v_seen := array[p ->> 'client_id'];
    if jsonb_typeof(p -> 'seen') = 'array' then
      v_seen := v_seen || array(select jsonb_array_elements_text(p -> 'seen'));
    end if;
    -- The note the entry already has, sent back unchanged.
    if not 'voice_file_id' = any (v_changed) then v_file := null; end if;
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
    set (mood, gratitude, reflection, voice_file_id, prompt, share_with_family, share_with, client_id) = (
      select
        case when 'mood' = any (n.changed) and (excluded.mood is not null or n.known) then excluded.mood else j.mood end,
        case when 'gratitude' = any (n.changed) and (excluded.gratitude is not null or n.known) then excluded.gratitude else j.gratitude end,
        case when 'reflection' = any (n.changed) and (excluded.reflection is not null or n.known) then excluded.reflection else j.reflection end,
        coalesce(excluded.voice_file_id, j.voice_file_id),
        -- The question goes with the reflection it was answered by, written or spoken.
        case when ('reflection' = any (n.changed) and excluded.reflection is not null) or excluded.voice_file_id is not null
             then excluded.prompt else j.prompt end,
        'family' = any (n.share), n.share, excluded.client_id
      from (
        select k.known, coalesce(v_changed, '{mood,gratitude,reflection}'::text[]) as changed,
               case when k.known then excluded.share_with
                    else array(select x from unnest(j.share_with) x where x = any (excluded.share_with) order by x) end as share
          from (select j.client_id::text = any (v_seen) as known) k
      ) n
    );
  return private.gratitude_streak(v_space, v_user);
end;
$$;
