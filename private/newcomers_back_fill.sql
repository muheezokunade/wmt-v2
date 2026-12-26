-- private.newcomers_back_fill()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222890000_first_day.sql

CREATE OR REPLACE FUNCTION private.newcomers_back_fill()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_n integer;
begin
  update private.rules_first r
     set counts_from = f.first_day
    from private.season_first_days f
    join public.space_settings ss on ss.space_id = f.space_id and f.season = any (ss.open_seasons)
   where r.space_id = f.space_id and r.counts_from is null
     -- Signed up from the season's sign-up day on (Saturday 26 December): anyone earlier is already counting with their
     -- family and buddy, and goes on exactly as before.
     and r.since >= f.signups_from
     -- No day of theirs has closed from their Day 1 on: the update may land just after midnight, when Day 1 is today.
     and not exists (select 1 from public.day_results d
                      where d.space_id = r.space_id and d.user_id = r.user_id and d.day >= coalesce(r.first_day, 'infinity'::date))
     and f.first_day > private.member_date(r.space_id, r.user_id)
     and not exists (select 1 from public.onboarding o where o.space_id = r.space_id and o.user_id = r.user_id and o.from_old_app);
  get diagnostics v_n = row_count;
  return v_n;
end;
$function$;
