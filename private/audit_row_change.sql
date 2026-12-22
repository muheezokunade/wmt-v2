-- private.audit_row_change()
-- Can run it: only other database functions
-- Trigger: memberships_audit on memberships, space_settings_audit on space_settings
-- Migrations that create or patch it:
--   20261201130000_spaces_core.sql

CREATE OR REPLACE FUNCTION private.audit_row_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  old_row jsonb := to_jsonb(old);
  new_row jsonb := to_jsonb(new);
  changed jsonb;
begin
  select coalesce(jsonb_object_agg(key, jsonb_build_object('from', old_row -> key, 'to', value)), '{}'::jsonb)
    into changed
    from jsonb_each(new_row)
   where key <> 'updated_at' and value is distinct from old_row -> key;

  if changed = '{}'::jsonb then
    return new;
  end if;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (
    (new_row ->> 'space_id')::uuid,
    private.current_user_id(),
    tg_table_name || '.update',
    tg_table_name,
    (new_row ->> tg_argv[0])::uuid,
    jsonb_build_object('changed', changed)
  );
  return new;
end;
$function$;
