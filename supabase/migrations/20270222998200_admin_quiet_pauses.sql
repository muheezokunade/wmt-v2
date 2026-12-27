-- ADMIN-QUIET (Reviewer, #830 28 Dec 00:20). The Members page worked out "quiet" from the last tick and ignored every pause,
-- so anyone away (an admin's full pause, or every action paused) showed "Quiet 5 days" and counted in "N quiet for 14 days or
-- more", and after a pause they counted as quiet from their last tick before it.
--
-- * Someone paused all day today (private.paused_whole_day, 998100) isn't quiet: status 'paused', no chip, and they sort with
--   those on track. Their row keeps "Paused to 3 Jan" or "All actions paused" as now. Real misses still make them at risk,
--   and a real overdue item or a blocked fee still makes them blocked.
-- * After a pause, quiet counts from the start of the day they came back (private.back_from_pause_at).
-- * The filter counts and "N quiet for 14 days or more" follow, as they read the status.
-- Undo: scripts/oneoff/2027-01-admin-quiet-undo.sql.

-- The start of the day after the last day before today on which they were paused all day, in their own time zone; null if none.
create function private.back_from_pause_at(p_space uuid, p_user uuid, p_today date)
returns timestamptz
language sql
stable security definer
set search_path = ''
as $$
  select ((max(c.e) + 1)::timestamp at time zone private.member_time_zone(p_space, p_user))
    from (select z.end_day as e from public.pauses z
           where z.space_id = p_space and z.user_id = p_user and z.cancelled_at is null and z.end_day < p_today
          union all
          select r.end_day from public.pause_requests r
           where r.space_id = p_space and r.user_id = p_user and r.status = 'approved' and not r.all_actions and r.end_day < p_today) c
   where private.paused_whole_day(p_space, p_user, c.e)
$$;
revoke all on function private.back_from_pause_at(uuid, uuid, date) from public, anon, authenticated;

do $$
declare
  f regprocedure := 'public.admin_members(uuid, boolean)'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_new text := v_old;
begin
  v_new := replace(v_new, E'               case when m.status <> \'active\' then \'inactive\'\n                    when blk.blocked then \'blocked\'\n                    when r.missed7 >= 3 then \'at_risk\'\n                    when q.quiet_days >= 3 then \'quiet\'\n                    else \'on_track\' end as status,\n               case when m.status <> \'active\' then 5 when blk.blocked then 1 when r.missed7 >= 3 then 0\n                    when q.quiet_days >= 3 then 2 else 3 end as sort_key', E'               case when m.status <> \'active\' then \'inactive\'\n                    when blk.blocked then \'blocked\'\n                    when r.missed7 >= 3 then \'at_risk\'\n                    when q.away then \'paused\'   -- ADMIN-QUIET (998200): away all day today, not quiet; no chip\n                    when q.quiet_days >= 3 then \'quiet\'\n                    else \'on_track\' end as status,\n               case when m.status <> \'active\' then 5 when blk.blocked then 1 when r.missed7 >= 3 then 0\n                    when q.away then 3 when q.quiet_days >= 3 then 2 else 3 end as sort_key');
  v_new := replace(v_new, E'            select floor(extract(epoch from v_now - coalesce(\n                     (select max(td.ticked_at) from public.task_days td where td.space_id = p_space and td.owner_id = m.user_id),\n                     m.created_at)) / 86400)::int as quiet_days offset 0) q', E'            -- ADMIN-QUIET (998200): away all day today (a full pause, or every action paused) counts no quiet days; after a\n            -- pause, quiet counts from the day they came back, not from their last tick before it.\n            select case when w.away then 0 else floor(extract(epoch from v_now - greatest(coalesce(\n                     (select max(td.ticked_at) from public.task_days td where td.space_id = p_space and td.owner_id = m.user_id),\n                     m.created_at), private.back_from_pause_at(p_space, m.user_id, d.today))) / 86400)::int end as quiet_days,\n                   w.away\n              from (select private.paused_whole_day(p_space, m.user_id, d.today) as away) w offset 0) q');
  if position('q.away then' in v_new) = 0 or position('back_from_pause_at' in v_new) = 0 then
    raise exception 'ADMIN-QUIET: public.admin_members has changed; update this migration';
  end if;
  execute v_new;
end;
$$;
