-- private.refuse_while_paused()
-- Can run it: only other database functions
-- Trigger: a_space_paused on community_posts, a_space_paused on extension_requests, a_space_paused on files, a_space_paused on free_days, a_space_paused on goals, a_space_paused on invites, a_space_paused on learn_study_days, a_space_paused on leave_days, a_space_paused on miss_items, a_space_paused on money_entries, a_space_paused on pardon_requests, a_space_paused on pauses, a_space_paused on payments, a_space_paused on quran_focus_sessions, a_space_paused on quran_recitations, a_space_paused on shop_redemptions, a_space_paused on slept_off_uses, a_space_paused on task_days, a_space_paused on tasks
-- Migrations that create or patch it:
--   20270221540000_mt05_platform_console.sql

CREATE OR REPLACE FUNCTION private.refuse_while_paused()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if (tg_table_name = 'payments' or private.current_user_id() is not null)
     and exists (select 1 from public.spaces where id = new.space_id and status = 'suspended') then
    raise exception 'space_paused' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;
