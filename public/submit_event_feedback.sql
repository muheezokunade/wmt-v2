-- public.submit_event_feedback(p_event text, p_first_name text, p_email text, p_was_there boolean, p_rating integer, p_takeaway text, p_better text, p_wmt text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270222997565_event_feedback.sql

CREATE OR REPLACE FUNCTION public.submit_event_feedback(p_event text, p_first_name text, p_email text, p_was_there boolean, p_rating integer, p_takeaway text, p_better text, p_wmt text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_event public.events;
  v_first text := btrim(regexp_replace(coalesce(p_first_name, ''), '\s+', ' ', 'g'));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_takeaway text := nullif(btrim(p_takeaway, E' \t\r\n'), '');
  v_better text := nullif(btrim(p_better, E' \t\r\n'), '');
begin
  select * into v_event from public.events e where e.key = p_event;
  if not found or not v_event.published then
    raise exception 'event_not_found' using errcode = '22023';
  end if;
  if v_event.recording_url is null then
    raise exception 'no_recording' using errcode = '22023';
  end if;
  if char_length(v_first) not between 1 and 80
     or char_length(v_email) > 254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     or p_was_there is null
     or (p_was_there and (p_rating is null or p_rating not between 1 and 4))
     or (not p_was_there and p_rating is not null)
     or char_length(v_takeaway) > 2000 or char_length(v_better) > 2000
     or p_wmt is null or p_wmt not in ('in', 'want', 'not_now') then
    raise exception 'invalid_feedback' using errcode = '22023';
  end if;
  insert into public.event_feedback as f (event_key, first_name, email, was_there, rating, takeaway, better, wmt)
  values (p_event, v_first, v_email, p_was_there, p_rating, v_takeaway, v_better, p_wmt)
  on conflict (event_key, email) do update
     set first_name = excluded.first_name, was_there = excluded.was_there, rating = excluded.rating,
         takeaway = excluded.takeaway, better = excluded.better, wmt = excluded.wmt, updated_at = now();
  return jsonb_build_object('recording_url', v_event.recording_url);
end
$function$;
