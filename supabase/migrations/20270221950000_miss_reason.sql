-- MISS-REASON (second audit, finding 6; #27, 22 Dec). A day closes as missed for one of three reasons, checked in
-- this order (private.close_member_day): something was overdue at the lock (DEC-21), a MUST was left undone, or it
-- was under the Space's standard. my_day returned only the status, and Today always said "Under 80%", wrong for a
-- day at exactly 80% with its MUST undone, or at 100% with something overdue.
--
-- my_day's result now carries the reason. It's read from what the close stored (blocked, must_missed), so days
-- already closed have it too. my_day is the member's own read: nobody else sees the reason.

create function private.missed_reason(r public.day_results)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when r.status <> 'missed' then null
    when r.blocked then 'overdue'
    when r.must_missed and coalesce((select s.non_negotiable_miss_is_missed_day from public.space_settings s
                                      where s.space_id = r.space_id), true) then 'must'
    else 'under'
  end
$$;
revoke all on function private.missed_reason(public.day_results) from public, anon, authenticated;

do $$
declare
  def text := pg_get_functiondef('public.my_day(uuid)'::regprocedure);
  old text := '''result'', (select jsonb_build_object(''status'', r.status, ''pct'', r.pct) from public.day_results r';
begin
  if position(old in def) = 0 then raise exception 'MISS-REASON: my_day has changed; update this migration'; end if;
  def := replace(def, old, '-- MISS-REASON: why the close made it a missed day (null if it isn''t one).
    ''result'', (select jsonb_build_object(''status'', r.status, ''pct'', r.pct, ''reason'', private.missed_reason(r)) from public.day_results r');
  execute def;
end $$;
