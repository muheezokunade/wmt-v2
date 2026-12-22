-- private.spaces_slug_guard()
-- Can run it: only other database functions
-- Trigger: spaces_slug_guard on spaces
-- Migrations that create or patch it:
--   20270221480000_mt08_reserved_slugs.sql

CREATE OR REPLACE FUNCTION private.spaces_slug_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if (tg_op = 'INSERT' or new.slug is distinct from old.slug)
     and (new.slug = any (private.reserved_space_slugs()) or new.slug like 'xn--%') then
    raise exception 'slug_reserved' using errcode = 'P0001', detail = new.slug;
  end if;
  return new;
end;
$function$;
