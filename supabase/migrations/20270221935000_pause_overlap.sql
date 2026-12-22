-- PAUSE-OVERLAP (Reviewer's review of #650, #27, 22 Dec). request_pause and admin_create_pause ask
-- private.pause_overlaps and then insert, with nothing holding the answer. Two admin pauses at the same moment both
-- went in: two live rows in pauses, and pauses_move_fee moved her next charge twice. Two requests at once both
-- waited, each stopping the other from being approved.
--
-- 1. Asking, approving and pausing directly take turns per member and Space, before the check.
-- 2. The table refuses two live pauses of one member that share a day, whoever writes them.

create extension if not exists btree_gist with schema extensions;

-- A pause moves the member's fee, so live pauses that already overlap aren't changed here: cancelling one would
-- move her next charge. If there are any, this stops with their number (no names) and nothing is applied.
do $$
declare
  v_pairs integer;
begin
  select count(*) into v_pairs
    from public.pauses a
    join public.pauses b on b.space_id = a.space_id and b.user_id = a.user_id and b.id > a.id
     and daterange(a.start_day, a.end_day, '[]') && daterange(b.start_day, b.end_day, '[]')
   where a.cancelled_at is null and b.cancelled_at is null;
  if v_pairs > 0 then
    raise exception 'PAUSE-OVERLAP: % pair(s) of live pauses overlap. Decide which to cancel first: it moves a fee.', v_pairs;
  end if;
end $$;

alter table public.pauses add constraint pauses_no_overlap
  exclude using gist (space_id with =, user_id with =, daterange(start_day, end_day, '[]') with &&)
  where (cancelled_at is null);

create function private.lock_pauses(p_space uuid, p_user uuid)
returns void
language sql
volatile
set search_path = ''
as $$ select pg_advisory_xact_lock(hashtextextended('wmt.pause:' || p_space || ':' || p_user, 0)) $$;
revoke all on function private.lock_pauses(uuid, uuid) from public, anon, authenticated;

-- Each waits its turn just before its own check, so the check sees every pause and request made before it.
do $$
declare
  f record;
  def text;
begin
  for f in select * from (values
    ('public.request_pause(uuid, date, date, boolean, uuid[], text, uuid)',
     '  if private.pause_overlaps(p_space, v_user, p_start, p_end) then', 'p_space, v_user'),
    ('public.admin_create_pause(uuid, uuid, date, date, boolean, uuid[], text)',
     '  if private.pause_overlaps(p_space, p_member, p_start, p_end) then', 'p_space, p_member'),
    ('private.apply_pause_request(uuid, date, uuid, text)',
     '  if private.pause_overlaps(r.space_id, r.user_id, p_from, r.end_day, r.id) then', 'r.space_id, r.user_id')
  ) as v (fn, old, who)
  loop
    def := pg_get_functiondef(f.fn::regprocedure);
    if position(f.old in def) = 0 then raise exception 'PAUSE-OVERLAP: % has changed; update this migration', f.fn; end if;
    execute replace(def, f.old, '  perform private.lock_pauses(' || f.who || ');  -- PAUSE-OVERLAP' || chr(10) || f.old);
  end loop;
end $$;
