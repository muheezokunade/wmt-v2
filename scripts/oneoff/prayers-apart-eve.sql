-- PRAYERS-APART (Reviewer, #830 27 Dec 17:32): the notice on the evening before the prayers stand on their own.
-- The Reviewer runs it on production on Thursday 31 December at about 19:00 Lagos. The morning one, on 1 January, comes
-- from the database's own sweep (branch 1), not from here.
--
-- * Everyone active in the WMT group gets it once, in the bell and on their phone: the same words for everyone, so it
--   gives nothing away about anyone (excused days included).
-- * Urgent, so the daily limit of 3 ordinary notices can't hold it back on the one evening it matters. Quiet hours don't
--   come into it at 19:00 either way.
-- * Once however often it's run: each member's notice has the same key, and a second run adds nothing.
-- * It refuses on any other day in Lagos, so it can't go out late by mistake.
-- * It writes counts only, never a name.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_day date := (private.rules_now() at time zone 'Africa/Lagos')::date;
  v_before integer;
  v_after integer;
  v_members integer;
begin
  if v_space is null then raise exception 'PRAYERS-APART-EVE: the WMT Space was not found'; end if;
  if v_day <> date '2026-12-31' then
    raise exception 'PRAYERS-APART-EVE: it is % in Lagos; this notice is for the evening of 31 December only', v_day;
  end if;
  select count(*) into v_before from public.notifications n where n.space_id = v_space and n.dedupe_key = 'prayers-apart-eve:2026-12-31';
  select count(*) into v_members from public.memberships m where m.space_id = v_space and m.status = 'active';
  perform private.queue_notification(v_space, m.user_id, 'system', 'From tomorrow, your five prayers stand on their own',
            'Tick all five each day: a prayer left unticked makes the day missed. Your 80% now comes from your own actions only.',
            '/today', 'prayers-apart-eve:2026-12-31', true)
     from public.memberships m
    where m.space_id = v_space and m.status = 'active';
  select count(*) into v_after from public.notifications n where n.space_id = v_space and n.dedupe_key = 'prayers-apart-eve:2026-12-31';
  raise notice 'PRAYERS-APART-EVE: % active members; % notices before this run, % now (% new)', v_members, v_before, v_after, v_after - v_before;
end $$;
commit;
