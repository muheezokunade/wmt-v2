-- public.coach_agree(p_version text, p_adult boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222893000_coach.sql

CREATE OR REPLACE FUNCTION public.coach_agree(p_version text, p_adult boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_settings private.coach_settings;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_adult is not true then raise exception 'adults_only' using errcode = '22023'; end if;
  if not private.coach_open_for(v_user) or private.coach_shut(v_user) then raise exception 'closed' using errcode = '22023'; end if;
  -- One at a time, so the last place can't go to two people.
  select * into v_settings from private.coach_settings for update;
  if p_version is distinct from v_settings.consent_version then raise exception 'old_version' using errcode = '22023'; end if;
  if exists (select 1 from public.coach_consents where user_id = v_user and stopped_at is null and version = p_version) then return; end if;
  update public.coach_consents set stopped_at = now() where user_id = v_user and stopped_at is null;   -- an older version
  if private.coach_full() then raise exception 'full' using errcode = '22023'; end if;
  insert into public.coach_consents (user_id, version, adult) values (v_user, p_version, true);
end;
$function$;
