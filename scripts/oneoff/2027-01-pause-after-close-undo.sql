-- Undo of 20270222998700 PAUSE-AFTER-CLOSE. Run by hand, on staging first, as one transaction:
--   psql -v ON_ERROR_STOP=1 -1 -f scripts/oneoff/2027-01-pause-after-close-undo.sql
-- It takes back exactly 998700's three patches (newest first, each found exactly once), drops private.pause_closes_again,
-- and drops miss_items.voided_from (which only remembers, for a pause taken back the same night, the status an item had
-- before a pause voided it). Days already closed again stay as they are: their results were written by the close itself.
-- Fingerprint test: 0 differences from the database before 998700.

create function pg_temp.pc_unpatch(p_fn regprocedure, p_new text, p_old text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_new, ''))) / greatest(length(p_new), 1);
begin
  if v_n <> 1 then
    raise exception 'PAUSE-AFTER-CLOSE undo: % is not as 998700 left it (found % times): %', p_fn, v_n, left(p_new, 80);
  end if;
  execute replace(v_def, p_new, p_old);
end;
$$;

select pg_temp.pc_unpatch('private.close_due_days(integer)',
$n$  -- PAUSE-AFTER-CLOSE: a paused day that "I slept off" held open, now closed for good.
  perform private.close_member_day(u.space_id, u.user_id, u.day)
     from public.slept_off_uses u
     join public.day_results r on r.space_id = u.space_id and r.user_id = u.user_id and r.day = u.day and r.status = 'missed'
    where u.open_until <= v_now and u.open_until > v_now - interval '30 minutes'
      and exists (select 1 from public.pause_requests q where q.space_id = u.space_id and q.user_id = u.user_id
                     and q.status = 'approved' and u.day between coalesce(q.effective_from, q.start_day) and q.end_day);
  perform private.prune_day_close_queue(1000);$n$,
$o$  perform private.prune_day_close_queue(1000);$o$);

select pg_temp.pc_unpatch('private.end_pause_steps(uuid, boolean, uuid)',
$n$    update public.pause_requests set status = 'cancelled', ended_by = p_by, ended_from = r.end_day, end_counted = 0 where id = r.id;
    -- PAUSE-AFTER-CLOSE: today had closed and the pause closed it again: back as it closed, each item as it was.
    if exists (select 1 from public.day_results x where x.space_id = r.space_id and x.user_id = r.user_id and x.day = v_today) then
      update public.miss_items set status = voided_from, voided_at = null, voided_from = null
       where space_id = r.space_id and member_id = r.user_id and day = v_today and status = 'void' and voided_from is not null;
      perform private.close_member_day(r.space_id, r.user_id, v_today);
    end if;
    return jsonb_build_object('started', true, 'counted', 0, 'kept', 0, 'today_counts', true);$n$,
$o$    update public.pause_requests set status = 'cancelled', ended_by = p_by, ended_from = r.end_day, end_counted = 0 where id = r.id;
    return jsonb_build_object('started', true, 'counted', 0, 'kept', 0, 'today_counts', true);$o$);

select pg_temp.pc_unpatch('private.apply_pause_request(uuid, date, uuid, text)',
$n$  returning * into r;
  perform private.pause_closes_again(r.space_id, r.user_id, p_from, r.end_day);   -- PAUSE-AFTER-CLOSE
  return r;$n$,
$o$  returning * into r;
  return r;$o$);

drop function private.pause_closes_again(uuid, uuid, date, date);
alter table public.miss_items drop column voided_from;
