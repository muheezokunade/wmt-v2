-- private.family_day_xp()
-- Can run it: only other database functions
-- Trigger: day_results_family_xp on day_results
-- Migrations that create or patch it:
--   20270109090000_rewards_engine.sql

CREATE OR REPLACE FUNCTION private.family_day_xp()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_family uuid;
  v_members uuid[];
begin
  if new.status not in ('met', 'perfect') then return null; end if;
  select fm.family_id into v_family from public.buddy_family_members fm
   where fm.space_id = new.space_id and fm.user_id = new.user_id
     and fm.joined_on <= new.day and (fm.left_on is null or fm.left_on > new.day)
   limit 1;
  if v_family is null then return null; end if;
  select array_agg(fm.user_id) into v_members from public.buddy_family_members fm
   where fm.family_id = v_family and fm.joined_on <= new.day and (fm.left_on is null or fm.left_on > new.day);
  if cardinality(v_members) < 2 then return null; end if;
  if (select count(*) from public.day_results r
       where r.space_id = new.space_id and r.day = new.day and r.user_id = any (v_members) and r.status in ('met', 'perfect'))
     = cardinality(v_members) then
    perform private.award_xp(new.space_id, m, 'family_on_track', format('family-day:%s:%s', v_family, new.day), new.day)
      from unnest(v_members) m;
  end if;
  return null;
end;
$function$;
