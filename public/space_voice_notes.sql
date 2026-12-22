-- public.space_voice_notes(p_space uuid, p_before timestamp with time zone, p_before_id uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221420000_voice_notes_page.sql

CREATE OR REPLACE FUNCTION public.space_voice_notes(p_space uuid, p_before timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_result jsonb;
begin
  if not private.community_allowed(p_space) then raise exception 'community_unavailable' using errcode = '42501'; end if;
  with notes as (
    select f.id, f.kind, f.duration_seconds, f.created_at, f.owner_id, o.first_name as name, b.first_name as for_name
      from public.files f
      join public.memberships m on m.space_id = f.space_id and m.user_id = f.owner_id and m.status = 'active'
      join public.profiles o on o.id = f.owner_id
      join lateral (select i.member_id from public.miss_items i
                     where i.file_id = f.id and i.space_id = f.space_id and i.status in ('submitted', 'confirmed') limit 1) i on true
      left join public.memberships bm on bm.space_id = f.space_id and bm.user_id = i.member_id and bm.status = 'active' and i.member_id <> f.owner_id
      left join public.profiles b on b.id = bm.user_id
     where f.space_id = p_space and f.visibility = 'space' and f.removed_at is null
       and (f.starred or f.retention_until is null or f.retention_until > now())
       and (p_before is null or f.created_at < p_before or (f.created_at = p_before and f.id > p_before_id))
     order by f.created_at desc, f.id limit 21
  ), page as (select * from notes order by created_at desc, id limit 20)
  select jsonb_build_object(
    'notes', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'seconds', p.duration_seconds,
                         'recorded_at', p.created_at, 'name', nullif(p.name, ''), 'for_name', nullif(p.for_name, ''),
                         'mine', p.owner_id = v_user) order by p.created_at desc, p.id) from page p), '[]'::jsonb),
    'more', (select count(*) > 20 from notes),
    'can_remove', private.has_role(p_space, '{owner,admin}'))
    into v_result;
  return v_result;
end;
$function$;
