-- JOIN-ANSWERS (#27, Claude 9's walk-through, 22 Dec): the Join page asks for a first name and what to work on, and the
-- welcome asked for both again, empty. Whoever signs up with a saved place (the same email they signed in with, confirmed) now finds
-- them filled in, on any device, and can still change them. Nothing they have already answered is replaced.
create function private.fill_from_place(p_space uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place public.website_registrations;
  v_focus text[];
begin
  select r.* into v_place
    from public.website_registrations r
    join auth.users u on r.email = lower(btrim(u.email)) and u.email_confirmed_at is not null
   where r.space_id = p_space and u.id = p_user
   order by r.created_at desc limit 1;
  if v_place.id is null then return; end if;

  -- UNIQUE-NAMES: somebody may have that name already. That must never stop them joining: the welcome asks for another.
  begin
    update public.profiles set first_name = left(btrim(v_place.first_name), 40)
     where id = p_user and coalesce(btrim(first_name), '') = '' and btrim(v_place.first_name) <> '';
  exception when unique_violation then null;
  end;

  -- The Join page's words (src/lib/seasonJoin.ts) as the welcome's own names for them (src/lib/onboarding.ts).
  select coalesce(array_agg(f.id order by f.n), '{}') into v_focus
    from (values (1, 'salah', 'pray on time'), (2, 'quran', 'qur''an'), (3, 'fitness', 'fitness'), (4, 'study', 'study'),
                 (5, 'career', 'career'), (6, 'business', 'business'), (7, 'finances', 'finances'), (8, 'family', 'family'),
                 (9, 'sleep', 'sleep'), (10, 'character', 'character')) as f (n, id, label)
   where f.label in (select lower(replace(x, '’', '''')) from unnest(v_place.focus) x);
  if cardinality(v_focus) = 0 then return; end if;
  insert into public.onboarding as o (space_id, user_id, step, focus)
  values (p_space, p_user, 1, v_focus)
  on conflict (space_id, user_id) do update set focus = excluded.focus
    where o.focus = '{}' and o.completed_at is null and not o.from_old_app;
end;
$$;
revoke all on function private.fill_from_place(uuid, uuid) from public, anon, authenticated;

do $$
declare
  def text := pg_get_functiondef('private.join_membership(uuid,uuid,public.space_role,jsonb,text,text)'::regprocedure);
  old text := '  insert into public.audit_log (';
begin
  if (length(def) - length(replace(def, old, ''))) / length(old) <> 1 then
    raise exception 'JOIN-ANSWERS: join_membership has changed; update this migration';
  end if;
  execute replace(def, old, '  -- JOIN-ANSWERS: the welcome starts with what they already told the Join page.
  perform private.fill_from_place(p_space, p_user);

' || old);
end $$;
