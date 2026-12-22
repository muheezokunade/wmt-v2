-- private.post_family_prompts()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261223090000_family_thread.sql
--   20270221114000_f20_three_spaces.sql

CREATE OR REPLACE FUNCTION private.post_family_prompts()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_now timestamptz := private.rules_now();
  v_count integer;
begin
  with families as (
    select f.space_id, f.id, coalesce(ss.default_time_zone, 'Africa/Lagos') as zone
      from public.buddy_families f
      join public.spaces sp on sp.id = f.space_id and sp.status = 'active'
      left join public.space_settings ss on ss.space_id = f.space_id
     where f.archived_at is null
  ), local as (
    select space_id, id, zone, (v_now at time zone zone) as ts from families
  )
  insert into public.family_posts (space_id, family_id, author_id, kind, body, created_at)
  select l.space_id, l.id, null, 'prompt',
         case extract(isodow from l.ts)
           when 1 then 'Monday check-in: what''s the one thing you''re focusing on this week?'
           else 'Thursday check-in: how is your week going? Share a win, or say where you need a hand.'
         end,
         v_now
    from local l
   where extract(isodow from l.ts) in (1, 4)
     and l.ts::time >= time '08:00'
     and not exists (select 1 from public.family_posts fp where fp.family_id = l.id and fp.kind = 'prompt'
                       and (fp.created_at at time zone l.zone)::date = l.ts::date);
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;
