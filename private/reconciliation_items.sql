-- private.reconciliation_items(p_items jsonb, p_space uuid, p_holder uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221452000_aud06_reconciliation_by_space.sql

CREATE OR REPLACE FUNCTION private.reconciliation_items(p_items jsonb, p_space uuid, p_holder uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(i.item order by i.n), '[]'::jsonb)
    from jsonb_array_elements(p_items) with ordinality i(item, n)
    left join public.payments p on p.reference = i.item ->> 'reference'
   where coalesce(p.space_id, p_holder) = p_space
$function$;
