-- Undo of 20270222998700 PAUSE-AFTER-CLOSE. Run by hand, on staging first, as one transaction:
--   psql -v ON_ERROR_STOP=1 -1 -f scripts/oneoff/2027-01-pause-after-close-undo.sql
-- It takes back exactly 998700's two patches (newest first, each found exactly once) and drops private.pause_closes_again.
-- Days already closed again, and pardons it closed, stay as they are: the close and the refund wrote them.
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


select pg_temp.pc_unpatch('private.end_pause_steps(uuid, boolean, uuid)',
$n$  if p_mistake and v_same_day then
    -- PAUSE-AFTER-CLOSE: today had closed and the pause closed it again. If it would be missed without the pause, a one-day
    -- pause is kept for today, as for past days below: paused, streak kept, nothing owed.
    if exists (select 1 from public.day_results x where x.space_id = r.space_id and x.user_id = r.user_id and x.day = v_today) then
      perform set_config('wmt.pause_kept_until', v_today::text, true);
      update public.pauses set cancelled_at = now() where id = r.pause_id and cancelled_at is null;
      begin
        v_status := private.close_member_day(r.space_id, r.user_id, v_today);
        if v_status is null or v_status::text not in ('met', 'perfect', 'no_tasks', 'free', 'leave') then
          raise exception using errcode = 'P0001', message = 'wmt_keep_paused';   -- undoes today's close
        end if;
      exception when sqlstate 'P0001' then
        if sqlerrm <> 'wmt_keep_paused' then raise; end if;
        insert into public.pauses (space_id, user_id, start_day, end_day) values (r.space_id, r.user_id, v_today, v_today)
        returning id into v_today_pause;
        update public.pause_requests
           set status = 'approved', end_day = v_today, ended_early_on = v_today, ended_from = r.end_day, ended_by = p_by,
               pause_id = v_today_pause, end_counted = 0
         where id = r.id;
        perform set_config('wmt.pause_kept_until', '', true);
        return jsonb_build_object('started', true, 'counted', 0, 'kept', 0);
      end;
      perform set_config('wmt.pause_kept_until', '', true);
    end if;
    update public.pauses set cancelled_at = now() where id = r.pause_id and cancelled_at is null;$n$,
$o$  if p_mistake and v_same_day then
    update public.pauses set cancelled_at = now() where id = r.pause_id and cancelled_at is null;$o$);

select pg_temp.pc_unpatch('private.apply_pause_request(uuid, date, uuid, text)',
$n$  returning * into r;
  perform private.pause_closes_again(r.space_id, r.user_id, p_from, r.end_day);   -- PAUSE-AFTER-CLOSE
  return r;$n$,
$o$  returning * into r;
  return r;$o$);

drop function private.pause_closes_again(uuid, uuid, date, date);
