-- public.event_going(p_key text)
-- Can run it: anon, authenticated, service_role
-- Migrations that create or patch it:
--   20270221860000_event_page_design.sql

CREATE OR REPLACE FUNCTION public.event_going(p_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_going integer;
  v_initials jsonb;
begin
  if not exists (select 1 from public.events e where e.key = p_key and e.published) then
    return null;
  end if;
  select count(*)::integer into v_going from public.event_registrations r where r.event_key = p_key;
  select coalesce(jsonb_agg(x.letter), '[]'::jsonb) into v_initials
    from (select upper(left(r.first_name, 1)) as letter
            from public.event_registrations r
           where r.event_key = p_key
           order by r.created_at desc
           limit 4) x;
  return jsonb_build_object('going', v_going, 'initials', v_initials);
end
$function$;
