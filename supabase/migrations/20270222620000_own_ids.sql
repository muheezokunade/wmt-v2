-- OWN-IDS (Reviewer, #27, 23 Dec): a new goal, a family message and a family voice note each have their own id from the app, as
-- posts and Money entries have, so the same one sent again after a lost answer is never a second one. An older app sends no id
-- and works as before.

-- A new goal sent again takes what's in it now: they may have changed a word between the two taps. Only until its first action
-- has started. After that the goal is as it was first saved, so this is no way round the month-end window.
do $$
declare
  v_fn regprocedure := 'public.save_goal(jsonb)'::regprocedure;
  def text := pg_get_functiondef(v_fn);
  v_pair text[];
begin
  foreach v_pair slice 1 in array array[
    [$o$  v_fields jsonb;
begin$o$, $n$  v_fields jsonb;
  v_new uuid := case when nullif(p ->> 'id', '') is null then nullif(p ->> 'new_id', '')::uuid end;
  v_again boolean := false;
begin$n$],
    [$o$  v_start := private.goal_change_starts(v_month, v_goal);$o$,
     $n$  -- OWN-IDS: the same new goal, sent again.
  if v_new is not null then
    perform pg_advisory_xact_lock(hashtextextended('new_goal:' || v_new::text, 0));
    select g.id into v_goal from public.goals g where g.id = v_new and g.owner_id = v_user and g.space_id = v_space and g.month = v_month;
    v_again := found;
    if v_again and (exists (select 1 from public.goals where id = v_goal and dropped_from is not null)
                    or exists (select 1 from public.tasks where goal_id = v_goal and owner_id = v_user and effective_from <= v_today)) then
      if exists (select 1 from public.goals where id = v_goal and lower(btrim(title)) = lower(btrim(p ->> 'title'))) then return v_goal; end if;
      -- Another goal typed over what was kept from the first: it's new, and mustn't be lost inside the old one.
      v_new := null; v_goal := null; v_again := false;
    end if;
  end if;
  v_start := private.goal_change_starts(v_month, case when not v_again then v_goal end);$n$],
    [$o$    insert into public.goals (space_id, owner_id, month, pillar, title, why, target_value, target_unit, position)
    values (v_space,$o$, $n$    insert into public.goals (id, space_id, owner_id, month, pillar, title, why, target_value, target_unit, position)
    values (coalesce(v_new, gen_random_uuid()), v_space,$n$]
  ] loop
    if length(def) - length(replace(def, v_pair[1], '')) <> length(v_pair[1]) then
      raise exception 'OWN-IDS: % has changed; update this migration', v_fn;
    end if;
    def := replace(def, v_pair[1], v_pair[2]);
  end loop;
  execute def;
end $$;

-- The app's id comes third and may be left out, so an older app's two still work. One function, not two, or the call is ambiguous.
drop function public.post_family_message(uuid, text);
create function public.post_family_message(p_space uuid, p_body text, p_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_family uuid;
  v_id uuid := coalesce(p_id, gen_random_uuid());
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  v_family := private.current_family(v_user, p_space);
  if v_family is null then raise exception 'no_family' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_body, ''))) = 0 then raise exception 'empty' using errcode = 'P0001'; end if;
  -- Before the insert, so a message that already went never meets the hourly limit.
  perform pg_advisory_xact_lock(hashtextextended('family_post:' || v_id::text, 0));
  if exists (select 1 from public.family_posts where id = v_id and author_id = v_user and family_id = v_family) then return v_id; end if;
  insert into public.family_posts (id, space_id, family_id, author_id, kind, body)
  values (v_id, p_space, v_family, v_user, 'text', left(btrim(p_body), 1000));
  return v_id;
end;
$$;
revoke all on function public.post_family_message(uuid, text, uuid) from public, anon;
grant execute on function public.post_family_message(uuid, text, uuid) to authenticated, service_role;

-- A recording is its own id: the same file in the same family is the same voice note.
do $$
declare
  v_fn regprocedure := 'public.post_family_voice(uuid,uuid,text)'::regprocedure;
  def text := pg_get_functiondef(v_fn);
  v_old text := $o$  insert into public.family_posts (space_id, family_id, author_id, kind, body, voice_file_id)$o$;
begin
  if length(def) - length(replace(def, v_old, '')) <> length(v_old) then
    raise exception 'OWN-IDS: % has changed; update this migration', v_fn;
  end if;
  execute replace(def, v_old, $n$  perform pg_advisory_xact_lock(hashtextextended('family_voice:' || p_file::text, 0));
  select id into v_id from public.family_posts where voice_file_id = p_file and author_id = v_user and family_id = v_family limit 1;
  if v_id is not null then return v_id; end if;
$n$ || v_old);
end $$;
