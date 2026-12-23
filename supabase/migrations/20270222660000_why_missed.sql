-- WHY-MISSED (#27, 23 Dec). A day at exactly 80% with a MUST left open closed as missed, and nobody could tell why: not
-- the member the next morning, nor the admin reading "scored 80%". The reason is already worked out from what the close
-- stored (private.missed_reason, MISS-REASON), so two reads that exist now carry it: my_day's yesterday, for the member
-- themself, and the admins' list of missed days, which checks for an owner or admin first. Only the word: overdue, must
-- or under. Never which action. The helper stays closed to signed-in people.
--
-- Both are patched in place, so what other updates changed in them stays. If the text isn't as expected, this stops.
do $$
declare
  c_day constant text := $o$'yesterday', (select jsonb_build_object('status', r.status, 'pct', r.pct) from$o$;
  c_admin constant text := $o$'pct', r.pct, 'blocked', r.blocked, 'must_missed', r.must_missed,$o$;
  def text;
begin
  def := pg_get_functiondef('public.my_day(uuid)'::regprocedure);
  if length(def) - length(replace(def, c_day, '')) <> length(c_day) then raise exception 'WHY-MISSED: my_day has changed; update this migration'; end if;
  execute replace(def, c_day, $n$'yesterday', (select jsonb_build_object('status', r.status, 'pct', r.pct, 'reason', private.missed_reason(r)) from$n$);

  def := pg_get_functiondef('public.missed_days_for_admin(uuid)'::regprocedure);
  if length(def) - length(replace(def, c_admin, '')) <> length(c_admin) then raise exception 'WHY-MISSED: missed_days_for_admin has changed; update this migration'; end if;
  execute replace(def, c_admin, c_admin || $n$ 'reason', private.missed_reason(r),$n$);
end $$;
