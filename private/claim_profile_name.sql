-- private.claim_profile_name()
-- Can run it: only other database functions
-- Trigger: profiles_unique_name on profiles
-- Migrations that create or patch it:
--   20270222168000_unique_names.sql

CREATE OR REPLACE FUNCTION private.claim_profile_name()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
