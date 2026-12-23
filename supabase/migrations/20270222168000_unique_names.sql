-- UNIQUE-NAMES (#27, Reviewer 23 Dec, for Muheez: "People cannot have the same username.")
--
-- No two accounts may have the same name. Capitals, spaces at the ends and double spaces don't make it different.
--
--   * Held in the database, so two people saving the same name at the same moment can't both get it: each name is a
--     row in private.profile_names, whose primary key is the name's key. The second writer waits for the first and
--     then finds it taken.
--   * Changing only the capitals or spacing of your own name changes nothing here, so it is always fine.
--   * Names already shared stay as they are. The oldest account with a name holds it; the others keep theirs, with no
--     row here, until they next change their name. Nothing is renamed, and nothing here can fail on them.
--   * The 29 December move never stops because of a name, nor does "Move me". migration.run sets names over a direct
--     database connection (move.sql, move-me.sql), not through the API. There a taken name is kept as it is, with no
--     row here, like the names already shared. Only a request through the API (a member, or a Worker with the service
--     key) is refused a taken name.
--   * A name is free only when nobody has it. When its holder lets it go (a new name, a cleared name, a deleted
--     account), it passes to the oldest other account that still has it, if there is one. So a name already shared, or
--     kept in the move, can't be taken by someone new when its first owner changes theirs.
--
-- The refusal says only that the name is taken, never whose it is: 'name_taken', with unique_violation (23505).

create function private.name_key(p_name text) returns text
  language sql immutable parallel safe set search_path = ''
as $$
  -- NFKC (no-break spaces, letters typed in two parts), lower case, NFKC again (a few letters, such as İ with an
  -- accent, change form when lowered, and the key must be its own key), curly and other apostrophes made one, then
  -- white space as before.
  select nullif(btrim(regexp_replace(
           translate(normalize(lower(normalize(p_name, NFKC)), NFKC), '’‘ʼ`', ''''''''''),
           '\s+', ' ', 'g')), '')
$$;

comment on function private.name_key(text) is
  'UNIQUE-NAMES: what makes two names the same: Unicode NFKC, lower case, every apostrophe the same, and any run of white space (tabs and line breaks too) made one space with the ends dropped.';

create table private.profile_names (
  key     text primary key check (key = private.name_key(key)),
  -- Deferred: a profile saved with its name already set writes this row before the profile row exists.
  user_id uuid not null unique references public.profiles (id) on delete cascade deferrable initially deferred
);

comment on table private.profile_names is
  'UNIQUE-NAMES: who holds each name. A profile with no row here kept a name that was already shared (or taken, in the move).';

revoke all on table private.profile_names from public, anon, authenticated;

-- Finding who else has a name, when it's let go.
create index profiles_name_key on public.profiles (private.name_key(first_name));

-- A name let go by p_from passes to the oldest other account that still has it. It never fails: if it's taken
-- meanwhile, nothing happens.
create function private.pass_on_name(p_key text, p_from uuid) returns void
  language sql security definer set search_path = ''
as $$
  insert into private.profile_names (key, user_id)
  select p_key, p.id
    from public.profiles p
   where p_key is not null
     and private.name_key(p.first_name) = p_key
     and p.id <> p_from
     and not exists (select 1 from private.profile_names n where n.user_id = p.id)
   order by p.created_at, p.id
   limit 1
     -- An account being deleted or renamed this moment is passed over, so this never waits on it or points at it.
     for share of p skip locked
  on conflict do nothing
$$;

-- Two changes that touch the same name wait for each other (a rename and a deletion, or two renames, of two people
-- who share a name), so neither fails. Keys are taken in order, so two of these can't wait on each other.
create function private.lock_names(p_a text, p_b text) returns void
  language sql set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('profile_name:' || k, 0))
    from (select distinct k from unnest(array[p_a, p_b]) k where k is not null order by k) keys
$$;

revoke all on function private.lock_names(text, text) from public, anon, authenticated;

revoke all on function private.pass_on_name(text, uuid) from public, anon, authenticated;

-- The names already there: the oldest account with each one holds it. Nobody is renamed.
insert into private.profile_names (key, user_id)
select distinct on (k) k, id
  from (select private.name_key(first_name) as k, id, created_at from public.profiles) p
 where k is not null
 order by k, created_at, id;

create function private.claim_profile_name() returns trigger
  language plpgsql security definer set search_path = ''
as $$
declare
  v_new text := private.name_key(new.first_name);
  v_old text := case when tg_op = 'UPDATE' then private.name_key(old.first_name) end;
  -- A request through the API runs as one of the API's roles (PostgREST sets the role for each request). migration.run,
  -- move-me.sql, migrations and the SQL editor connect directly, with no such role. The 'role' setting is the caller's
  -- even inside this security definer function, whose current_user is its owner.
  v_api boolean := current_setting('role', true) in ('authenticated', 'anon', 'service_role');
  v_released text;
begin
  -- Only the capitals or the spacing changed (or nothing): still the same name.
  if v_new is not distinct from v_old then
    return new;
  end if;

  perform private.lock_names(v_old, v_new);
  -- Let go of the old name (to the oldest other account that has it), then take the new one if nobody holds it.
  delete from private.profile_names where user_id = new.id returning key into v_released;
  perform private.pass_on_name(v_released, new.id);
  if v_new is null then
    return new;
  end if;

  -- Through the API, a name anyone else has is taken, held or not: a hand-over can pass over someone being saved at
  -- that moment, and then nobody holds it. Over a direct connection (the move), take it only if nobody holds it.
  if not (v_api and exists (select 1 from public.profiles p
                             where private.name_key(p.first_name) = v_new and p.id <> new.id)) then
    insert into private.profile_names (key, user_id) values (v_new, new.id) on conflict (key) do nothing;
  end if;
  if exists (select 1 from private.profile_names where key = v_new and user_id = new.id) then
    return new;
  end if;

  if v_api then
    raise exception 'name_taken'
      using errcode = 'unique_violation',
            hint = 'That name is taken. Please choose another, for example by adding your surname.';
  end if;
  -- Direct connection (the move): the name stays, held by its first owner.
  return new;
end
$$;

revoke all on function private.claim_profile_name() from public, anon, authenticated;

create trigger profiles_unique_name
  before insert or update of first_name on public.profiles
  for each row execute function private.claim_profile_name();

-- A deleted account's name passes on too, or is free if nobody else has it.
create function private.release_profile_name() returns trigger
  language plpgsql security definer set search_path = ''
as $$
declare
  v_released text;
begin
  perform private.lock_names(private.name_key(old.first_name), null);
  delete from private.profile_names where user_id = old.id returning key into v_released;
  perform private.pass_on_name(coalesce(v_released, private.name_key(old.first_name)), old.id);
  return old;
end
$$;

revoke all on function private.release_profile_name() from public, anon, authenticated;

create trigger profiles_release_name
  after delete on public.profiles
  for each row execute function private.release_profile_name();
