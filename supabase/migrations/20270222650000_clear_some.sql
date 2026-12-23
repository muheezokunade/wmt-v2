-- CLEAR-SOME (Muheez, 23 Dec, #27): an admin clears only what they choose of what a missed day still asks for, and the rest
-- stays owed. Until now Clear settled all of it: both voice notes and the donation.
--
-- * clear_missed_items takes an optional list of items. None sent means all of them, as before, so the app that is live when
--   this runs still works. It's one function: the old one goes, so nobody can be answered by either.
-- * An item that isn't of that member, day and group is refused, and nothing is cleared.
-- * Two admins at once take turns on the day, so what each notice says is still owed is true.
-- * Someone with something left is told what was cleared and what they still owe, once for each clearing. "You no longer owe
--   anything" goes only to someone who doesn't.
-- Everything else stays: never the admin's own item, what was sent is confirmed, one audit row each.
create function pg_temp.swap(p_def text, p_old text, p_new text) returns text language plpgsql as $$
begin
  if (length(p_def) - length(replace(p_def, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'CLEAR-SOME: clear_missed_items has changed; update this migration (%)', left(p_old, 60);
  end if;
  return replace(p_def, p_old, p_new);
end $$;

do $do$
declare
  def text := pg_get_functiondef('public.clear_missed_items(uuid, uuid, date)'::regprocedure);
begin
  def := pg_temp.swap(def, '(p_space uuid, p_member uuid, p_day date)', '(p_space uuid, p_member uuid, p_day date, p_items uuid[] default null)');
  def := pg_temp.swap(def, $o$  v_own integer := 0;
begin
  perform private.require_admin(p_space);
$o$, $n$  v_own integer := 0;
  v_ids uuid[] := '{}';
  v_person uuid;
  v_kinds text;
  v_did text;
  v_left text;
begin
  perform private.require_admin(p_space);
  -- CLEAR-SOME: the whole day is held first, so a second admin waits and then sees what the first one left.
  perform 1 from public.miss_items where space_id = p_space and member_id = p_member and day = p_day order by id for update;
  if p_items is not null and (cardinality(p_items) = 0 or exists (
       select 1 from unnest(p_items) x
        where not exists (select 1 from public.miss_items i where i.id = x and i.space_id = p_space and i.member_id = p_member and i.day = p_day))) then
    raise exception 'wrong_items' using errcode = 'P0001';
  end if;
$n$);
  def := pg_temp.swap(def, $o$status in ('open', 'submitted') order by id for update$o$,
                           $n$status in ('open', 'submitted') and (p_items is null or id = any (p_items)) order by id for update$n$);
  def := pg_temp.swap(def, $o$    v_cleared := v_cleared + 1;
$o$, $n$    v_cleared := v_cleared + 1;
    v_ids := v_ids || v_item.id;
$n$);
  def := pg_temp.swap(def, $o$  perform private.queue_notification(p_space, x, 'system', 'Cleared by an admin',
            'You no longer owe anything for the missed day on ' || to_char(p_day, 'Dy FMDD Mon') || '.',
            '/today', 'miss-cleared:' || p_member || ':' || p_day || ':' || x, true)
     from unnest(v_people) x;
$o$, $n$  foreach v_person in array v_people loop
    with mine as (
      select i.*, case i.kind when 'donation' then '₦' || to_char(coalesce(i.amount_kobo, 0) / 100, 'FM999,999,999') || ' donation' else 'voice note' end as words,
             i.due_at at time zone private.member_time_zone(p_space, v_person) as due
        from public.miss_items i where i.space_id = p_space and i.member_id = p_member and i.day = p_day and i.owner_id = v_person)
    select string_agg(m.kind::text, '+' order by m.kind) filter (where m.id = any (v_ids)),
           string_agg(m.words, ' and ' order by m.kind) filter (where m.id = any (v_ids)),
           string_agg(case when m.status = 'submitted' then format('Your %s is with an admin to check.', m.words)
                           when exists (select 1 from private.overdue_items(p_space, v_person, private.rules_now()) o where o.id = m.id)
                             then format('Still owed: your %s. It''s late, so ticking stays paused until it''s done.', m.words)
                           when m.due_at <= private.rules_now() then format('Still owed: your %s.', m.words)
                           else format('Still owed: your %s, by %s.', m.words,
                                       replace(lower(to_char(m.due, 'FMHH12:MIam')), ':00', '') || to_char(m.due, ' Dy FMDD Mon')) end, ' ' order by m.kind)
             filter (where m.status in ('open', 'submitted'))
      into v_kinds, v_did, v_left from mine m;
    -- What's left makes it a notice of its own: clearing the rest later sends another.
    -- The title says what was cleared, so what they still owe is what shows of the line under it.
    perform private.queue_notification(p_space, v_person, 'system',
              case when v_left is null then 'Cleared by an admin' else upper(left(v_did, 1)) || substr(v_did, 2) || ' cleared for ' || to_char(p_day, 'Dy FMDD Mon') end,
              coalesce(left(v_left, 200), 'You no longer owe anything for the missed day on ' || to_char(p_day, 'Dy FMDD Mon') || '.'),
              '/today', 'miss-cleared:' || p_member || ':' || p_day || ':' || v_person || case when v_left is null then '' else ':' || v_kinds end, true);
  end loop;
$n$);
  drop function public.clear_missed_items(uuid, uuid, date);
  execute def;
end $do$;
drop function pg_temp.swap(text, text, text);

revoke all on function public.clear_missed_items(uuid, uuid, date, uuid[]) from public, anon;
grant execute on function public.clear_missed_items(uuid, uuid, date, uuid[]) to authenticated, service_role;
