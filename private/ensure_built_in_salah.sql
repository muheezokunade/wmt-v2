-- private.ensure_built_in_salah(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261221090000_built_in_salah.sql
--   20270128094000_jumuah_taraweeh.sql

CREATE OR REPLACE FUNCTION private.ensure_built_in_salah(p_space uuid, p_user uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_count integer;
begin
  if not coalesce((select salah_built_in from public.space_settings where space_id = p_space), false) then return 0; end if;
  if not exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active') then return 0; end if;
  insert into public.tasks (space_id, owner_id, goal_id, builtin, title, schedule, anchor, must, effective_from)
  select p_space, p_user, null, b.key, b.title, 'daily', b.anchor::public.time_anchor, false, private.member_date(p_space, p_user) + 1
    from (values ('fajr', 'Fajr', 'after_fajr'), ('dhuhr', 'Dhuhr', 'after_zuhr'), ('asr', 'Asr', 'after_asr'),
                 ('maghrib', 'Maghrib', 'after_maghrib'), ('isha', 'Isha', 'after_isha'),
                 ('taraweeh', 'Taraweeh', 'after_isha')) as b (key, title, anchor)
   where not exists (select 1 from public.tasks t where t.space_id = p_space and t.owner_id = p_user
                        and t.builtin = b.key and t.effective_to is null);
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;
