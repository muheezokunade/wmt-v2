-- private.prayers_apart_block(p_space uuid, p_user uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222997500_prayers_apart.sql

CREATE OR REPLACE FUNCTION private.prayers_apart_block(p_space uuid, p_user uuid, p_day date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c record;
begin
  if not private.prayers_apart_on(p_space, p_day) then return null; end if;
  select * into c from private.prayers_apart_counts(p_space, p_user, p_day);
  return jsonb_build_object('due', c.due, 'done', c.prayers_done, 'left', to_jsonb(c.prayers_left),
                            'compulsory', c.compulsory and c.due > 0, 'own_total', c.own_total, 'own_done', c.own_done);
end;
$function$;
