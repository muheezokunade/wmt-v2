-- D-18: journal history where it's written, and sharing per entry (Dec-40; 07 C4).
--
-- An entry can be shared with any of the member's family, current buddy and current mentor (the
-- support-plan mentor, D-06); private by default. share_with replaces the single family flag
-- (kept in step, so nothing older breaks). Who may read an entry, and play its voice note:
--   the member; their Buddy Family for 'family'; their CURRENT buddy for 'buddy'; the CURRENT
--   mentor of an active support plan for 'mentor'. Owners and admins never (unchanged).
-- Also my_gratitude_streak(space) for the history's header.

alter table public.journal_entries
  add column share_with text[] not null default '{}'
    check (share_with <@ array['family', 'buddy', 'mentor']::text[]);
update public.journal_entries set share_with = '{family}' where share_with_family;

-- The reader's current buddy in Space p_space is p_user (a 'buddy' pair, started, not ended).
create function private.is_current_buddy(p_space uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.buddy_pairs bp
     where bp.space_id = p_space and bp.kind = 'buddy'
       and private.current_user_id() in (bp.member_a, bp.member_b) and p_user in (bp.member_a, bp.member_b)
       and p_user <> private.current_user_id()
       and bp.started_on <= private.member_today(private.current_user_id())
       and (bp.ended_on is null or bp.ended_on > private.member_today(private.current_user_id()))
  )
$$;

-- The reader is p_user's mentor on an active support plan in Space p_space.
create function private.is_current_mentor(p_space uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.support_plans sp
     where sp.space_id = p_space and sp.user_id = p_user and sp.mentor_id = private.current_user_id()
       and sp.started_on <= private.member_today(p_user)
       and (sp.ended_on is null or sp.ended_on > private.member_today(p_user))
  )
$$;

-- May the signed-in reader see an entry of p_user, in Space p_space, shared with p_share? The buddy
-- pair and the support plan must be in the entry's own Space (review of #60).
create function private.journal_shared_with_me(p_space uuid, p_user uuid, p_share text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select ('family' = any (p_share) and private.shares_family(p_user))
      or ('buddy' = any (p_share) and private.is_current_buddy(p_space, p_user))
      or ('mentor' = any (p_share) and private.is_current_mentor(p_space, p_user))
$$;

revoke execute on function private.is_current_buddy(uuid, uuid), private.is_current_mentor(uuid, uuid),
  private.journal_shared_with_me(uuid, uuid, text[]) from public, anon;
-- Row security runs these as the reader, so signed-in members may call them (they only answer
-- about the signed-in reader).
grant execute on function private.is_current_buddy(uuid, uuid), private.is_current_mentor(uuid, uuid),
  private.journal_shared_with_me(uuid, uuid, text[]) to authenticated;

drop policy journal_entries_select on public.journal_entries;
create policy journal_entries_select on public.journal_entries for select to authenticated
  using (user_id = (select private.current_user_id()) or private.journal_shared_with_me(space_id, user_id, share_with));

drop policy files_select on public.files;
create policy files_select on public.files for select to authenticated using (
  owner_id = (select private.current_user_id())
  or (kind <> 'journal_note' and private.has_role(space_id, '{owner,admin}'))
  or (kind = 'journal_note' and exists (
        select 1 from public.journal_entries j
         where j.voice_file_id = files.id and private.journal_shared_with_me(j.space_id, j.user_id, j.share_with)))
);

-- save_journal_entry now takes share_with (an array of family, buddy, mentor); the old
-- share_with_family: true still means family.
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

-- The member's own gratitude streak, for the history's header.
create function public.my_gratitude_streak(p_space uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.is_member(p_space) then private.gratitude_streak(p_space, private.current_user_id()) end
$$;
revoke execute on function public.my_gratitude_streak(uuid) from public, anon;
grant execute on function public.my_gratitude_streak(uuid) to authenticated;
