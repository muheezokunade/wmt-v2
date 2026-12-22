-- private.g04_backfill_belts()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221200000_g04_belt_backfill_report.sql

CREATE OR REPLACE FUNCTION private.g04_backfill_belts()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_recorded_at timestamptz := clock_timestamp();
begin
  -- Keep the first snapshot stable if a privileged operator repeats the procedure.
  insert into private.g04_belt_backfill_report (membership_id, old_belt, new_belt, xp, recorded_at)
  select m.id, coalesce(b.belt, 'white'), coalesce(b.belt, 'white'), coalesce(s.xp, 0), v_recorded_at
    from public.memberships m
    left join public.member_stats s on s.space_id = m.space_id and s.user_id = m.user_id
    left join lateral (
      select mb.belt from public.member_belts mb
       where mb.space_id = m.space_id and mb.user_id = m.user_id
       order by mb.rank desc limit 1
    ) b on true
   where m.status = 'active'
  on conflict (membership_id) do nothing;

  -- Preserve every reached row. Mark historical catch-up rows as seen; G-06 issues
  -- each corresponding certificate through the existing trigger.
  insert into public.member_belts (space_id, user_id, belt, rank, xp_at, reached_at, seen_at)
  select m.space_id, m.user_id, l.belt, l.rank, r.xp, now(), now()
    from private.g04_belt_backfill_report r
    join public.memberships m on m.id = r.membership_id
    join private.belt_lines() l on l.rank = 0 or l.xp <= r.xp
   where r.recorded_at = v_recorded_at and m.status = 'active'
  on conflict (space_id, user_id, belt) do nothing;

  update private.g04_belt_backfill_report r
     set new_belt = (
       select mb.belt
         from public.member_belts mb
        where mb.space_id = m.space_id and mb.user_id = m.user_id
        order by mb.rank desc limit 1
     )
    from public.memberships m
   where m.id = r.membership_id and m.status = 'active' and r.recorded_at = v_recorded_at;
end;
$function$;
