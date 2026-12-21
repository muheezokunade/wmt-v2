-- PAUSE-FOLLOWUPS (Reviewer's review of #650, #27, 22 Dec).

-- 1. A pause a member booked herself before PAUSE-REQUEST can still be cancelled until it starts, from the same
--    screen as her requests. By id and never one that came from a request (cancel_pause_request does those):
--    cancel_pause cancels every pause of hers that hasn't started, an approved request's included.
--    Cancelling moves the fee back (pauses_move_fee), as it always did.
create function public.cancel_booked_pause(p_pause uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  p public.pauses;
begin
  select * into p from public.pauses where id = p_pause and user_id = v_user for update;
  if p.id is null or not private.is_member(p.space_id) or p.cancelled_at is not null
     or exists (select 1 from public.pause_requests r where r.pause_id = p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.start_day <= private.member_date(p.space_id, v_user) then
    raise exception 'already_started' using errcode = 'P0001';
  end if;
  update public.pauses set cancelled_at = now() where id = p.id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p.space_id, v_user, 'pause.cancelled', 'pauses', p.id, jsonb_build_object('start', p.start_day, 'end', p.end_day, 'was', 'booked'));
end;
$$;
revoke all on function public.cancel_booked_pause(uuid) from public, anon;
grant execute on function public.cancel_booked_pause(uuid) to authenticated;

-- 2. A photo uploaded with a request that was then refused is hers to throw away: hidden at once, and the nightly
--    retention job deletes it from storage. Never one that a request uses.
create function public.discard_pause_photo(p_file uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  update public.files f set removed_at = now(), retention_until = now()
   where f.id = p_file and f.owner_id = v_user and f.kind = 'pause_photo' and f.removed_at is null
     and not exists (select 1 from public.pause_requests r where r.photo_file_id = f.id);
end;
$$;
revoke all on function public.discard_pause_photo(uuid) from public, anon;
grant execute on function public.discard_pause_photo(uuid) to authenticated;

-- 3. PAUSE-OVERDUE (Muheez, 22 Dec): she can ask for a pause while something is overdue, and the admin deciding it
--    sees that, by kind only: 'missed_day' (a voice note or donation owed for a missed day) or 'fee' (her membership).
--    Only on a waiting request, and only through this function, which require_admin guards.
do $$
declare
  f constant regprocedure := 'public.pause_requests_for_admin(uuid)';
  def text := pg_get_functiondef(f);
  old constant text := $o$             'history', jsonb_build_object($o$;
begin
  if (length(def) - length(replace(def, old, ''))) <> length(old) then
    raise exception 'PAUSE-OVERDUE: % has changed; update this migration', f;
  end if;
  execute replace(def, old, $n$             'overdue', case when r.status = 'waiting' then (
               select coalesce(jsonb_agg(k.kind order by k.kind desc), '[]'::jsonb) from (
                 select distinct case when exists (select 1 from public.subscriptions s where s.id = o.id)
                                      then 'fee' else 'missed_day' end as kind
                   from private.overdue_items(r.space_id, r.user_id, private.rules_now()) o) k) else '[]'::jsonb end,
$n$ || old);
end $$;
