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
--   * A deleted account's name is free again: its row goes with the profile (on delete cascade), and so does it when
--     a name is cleared.
--
-- The refusal says only that the name is taken, never whose it is: 'name_taken', with unique_violation (23505).

create function private.name_key(p_name text) returns text
  language sql immutable parallel safe set search_path = ''
as $$ select nullif(lower(regexp_replace(btrim(p_name), '\s+', ' ', 'g')), '') $$;

comment on function private.name_key(text) is
  'UNIQUE-NAMES: what makes two names the same: lower case, spaces at the ends dropped, runs of spaces made one.';

create table private.profile_names (
  key     text primary key check (key = private.name_key(key)),
  user_id uuid not null unique references public.profiles (id) on delete cascade
);

comment on table private.profile_names is
  'UNIQUE-NAMES: who holds each name. A profile with no row here kept a name that was already shared (or taken, in the move).';

revoke all on table private.profile_names from public, anon, authenticated;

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
begin
  -- Only the capitals or the spacing changed (or nothing): still the same name.
  if v_new is not distinct from v_old then
    return new;
  end if;

  -- Let go of the old name, then take the new one if nobody holds it.
  delete from private.profile_names where user_id = new.id;
  if v_new is null then
    return new;
  end if;

  insert into private.profile_names (key, user_id) values (v_new, new.id) on conflict (key) do nothing;
  if found then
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
