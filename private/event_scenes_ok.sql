-- private.event_scenes_ok(p_scenes jsonb)
-- Can run it: anon, authenticated, service_role
-- Migrations that create or patch it:
--   20270221850000_events.sql
--   20270221860000_event_page_design.sql

CREATE OR REPLACE FUNCTION private.event_scenes_ok(p_scenes jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select jsonb_typeof(p_scenes) = 'array' and jsonb_array_length(p_scenes) <= 3
     and not exists (
       select 1 from jsonb_array_elements(p_scenes) x
        where jsonb_typeof(x) <> 'object'
           or (select count(*) from jsonb_object_keys(x) k where k not in ('title', 'text', 'image', 'chips')) > 0
           or jsonb_typeof(x -> 'title') is distinct from 'string' or char_length(x ->> 'title') not between 1 and 80
           or jsonb_typeof(x -> 'text') is distinct from 'string' or char_length(x ->> 'text') > 200
           or jsonb_typeof(x -> 'image') is distinct from 'string' or (x ->> 'image') !~ '^[a-z0-9-]{2,40}$'
           or (x ? 'chips' and (
                 jsonb_typeof(x -> 'chips') is distinct from 'array' or jsonb_array_length(x -> 'chips') > 6
                 or exists (select 1 from jsonb_array_elements(x -> 'chips') c
                             where jsonb_typeof(c) is distinct from 'string' or char_length(c #>> '{}') not between 1 and 20))))
$function$;
