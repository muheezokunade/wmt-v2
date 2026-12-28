-- Undo ADMIN-QUIET (20270222998200), by itself: admin_members as before, and the helper gone. Run before undoing 998100.
-- Run with psql -v ON_ERROR_STOP=1 -1 -f. Afterwards remove the migration's row from supabase_migrations.schema_migrations.
do $$
declare
  f regprocedure := 'public.admin_members(uuid, boolean)'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_new text := v_old;
begin
  v_new := replace(v_new, E'               case when m.status <> \'active\' then \'inactive\'\n                    when blk.blocked then \'blocked\'\n                    when r.missed7 >= 3 then \'at_risk\'\n                    when q.away then \'paused\'   -- ADMIN-QUIET (998200): away all day today, not quiet; no chip\n                    when q.quiet_days >= 3 then \'quiet\'\n                    else \'on_track\' end as status,\n               case when m.status <> \'active\' then 5 when blk.blocked then 1 when r.missed7 >= 3 then 0\n                    when q.away then 3 when q.quiet_days >= 3 then 2 else 3 end as sort_key', E'               case when m.status <> \'active\' then \'inactive\'\n                    when blk.blocked then \'blocked\'\n                    when r.missed7 >= 3 then \'at_risk\'\n                    when q.quiet_days >= 3 then \'quiet\'\n                    else \'on_track\' end as status,\n               case when m.status <> \'active\' then 5 when blk.blocked then 1 when r.missed7 >= 3 then 0\n                    when q.quiet_days >= 3 then 2 else 3 end as sort_key');
  v_new := replace(v_new, E'            -- ADMIN-QUIET (998200): away all day today (a full pause, or every action paused) counts no quiet days; after a\n            -- pause, quiet counts from the day they came back, not from their last tick before it.\n            select case when w.away then 0 else floor(extract(epoch from v_now - greatest(coalesce(\n                     (select max(td.ticked_at) from public.task_days td where td.space_id = p_space and td.owner_id = m.user_id),\n                     m.created_at), private.back_from_pause_at(p_space, m.user_id, d.today))) / 86400)::int end as quiet_days,\n                   w.away\n              from (select private.paused_whole_day(p_space, m.user_id, d.today) as away) w offset 0) q', E'            select floor(extract(epoch from v_now - coalesce(\n                     (select max(td.ticked_at) from public.task_days td where td.space_id = p_space and td.owner_id = m.user_id),\n                     m.created_at)) / 86400)::int as quiet_days offset 0) q');
  if position('q.away then' in v_new) > 0 or position('back_from_pause_at' in v_new) > 0 then
    raise exception 'admin_members is not as 998200 left it';
  end if;
  execute v_new;
end;
$$;
drop function private.back_from_pause_at(uuid, uuid, date);
