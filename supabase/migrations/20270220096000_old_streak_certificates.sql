-- Dec-50 (Muheez, 5 Dec): recognise old-app streaks. A moved member whose old-app days reached 30, 100 or
-- 365 in a row gets that streak certificate in v2, marked "Reached in WMT before the new app" and dated the
-- day it was reached. No XP (Dec-45 still holds): the certificate is issued directly, not through the
-- streak XP rule, which the move turns off.
--
-- "In a row" is v2's own rule (private.refresh_streak), replayed over the member's moved days: met and
-- perfect days count, a missed day starts again, and leave, free, paused, pardoned and no-task days
-- neither count nor break it. Only days before the cutover (the old app's days) are read, so running
-- the move again later never labels a v2 streak as an old one. Each certificate is issued once.

create function migration.run_old_streaks(p_email text default null, p_cutover date default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_cutover date := coalesce(p_cutover, (private.rules_now() at time zone 'Africa/Lagos')::date);
  m record;
  d record;
  v_run integer;
  v_n integer;
  v_issued jsonb := '{"30": 0, "100": 0, "365": 0}';
begin
  if v_space is null then raise exception 'no WMT space'; end if;
  for m in select im.new_id as uid
             from migration.old_users u
             join migration.id_map im on im.old_table = 'users' and im.old_id = u.id::text
            where p_email is null or lower(u.email) = lower(p_email)
            order by u.id loop
    v_run := 0;
    for d in select r.day, r.status from public.day_results r
              where r.space_id = v_space and r.user_id = m.uid and r.day < v_cutover
              order by r.day loop
      if d.status in ('met', 'perfect') then
        v_run := v_run + 1;
        foreach v_n in array array[30, 100, 365] loop
          -- Dated the day it was reached (noon UTC, so the date reads the same in every member's zone).
          if v_run = v_n and private.issue_certificate(v_space, m.uid, 'streak', v_n::text, v_n || ' days in a row',
               'Reached in WMT before the new app', (d.day + time '12:00') at time zone 'UTC') is not null then
            v_issued := jsonb_set(v_issued, array[v_n::text], to_jsonb((v_issued ->> v_n::text)::int + 1));
          end if;
        end loop;
      elsif d.status = 'missed' then
        v_run := 0;
      end if;
    end loop;
  end loop;
  return jsonb_build_object('old_streak_certificates', v_issued);
end;
$$;

-- run_history: everything it did before (renamed), then the old streaks, once the old days are closed.
alter function migration.run_history(text, date) rename to run_history_before_streaks;
create function migration.run_history(p_email text default null, p_cutover date default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  return migration.run_history_before_streaks(p_email, p_cutover) || migration.run_old_streaks(p_email, p_cutover);
end;
$$;

revoke execute on function migration.run_old_streaks(text, date), migration.run_history(text, date),
  migration.run_history_before_streaks(text, date) from public, anon, authenticated;
