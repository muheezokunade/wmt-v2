-- TICKS-WHILE-CHECKED (Muheez, 23 Dec, #27): ticking goes on while an admin checks a WhatsApp voice note.
--
-- Until now "I sent it on WhatsApp" counted only once an admin confirmed it, so someone who sent their note on time still lost
-- the day if nobody checked before 11pm. Now it counts from the tap, as a note recorded in the app does. If an admin asks for
-- it again and its deadline has passed, ticking pauses from that moment, and never for the days before it.
--   * Asked again late at night (from two hours before the day locks until 9am), the member has until 9am in their own time
--     zone, so nobody loses a day to a message that came at 10:45pm. Donation proofs too.
-- Earlier days keep the rule they closed under. Nobody's days, coins or what they owe change when this runs.
create table if not exists private.rule_dates (
  rule text primary key,
  starts_at timestamptz not null
);
alter table private.rule_dates enable row level security;
revoke all on private.rule_dates from public, anon, authenticated;
insert into private.rule_dates (rule, starts_at) values ('ticks_while_checked', now());

-- The time something was with an admin before it was asked for again, or a WhatsApp note recorded in the app instead. Without this,
-- a day that closed in that time could turn into a missed one if it's ever counted again (a late tick from an offline phone).
create table private.note_checks (
  item_id uuid not null references public.miss_items (id) on delete cascade,
  sent_at timestamptz not null,
  until_at timestamptz not null,
  primary key (item_id, sent_at)
);
alter table private.note_checks enable row level security;
revoke all on private.note_checks from public, anon, authenticated;

create function private.note_check_ended() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into private.note_checks (item_id, sent_at, until_at)
  values (old.id, old.submitted_at, greatest(old.submitted_at, private.rules_now()))
  on conflict (item_id, sent_at) do nothing;
  return null;
end $$;
revoke all on function private.note_check_ended() from public, anon, authenticated;
create trigger miss_items_note_check_ended after update of submitted_at on public.miss_items
  for each row when (old.status = 'submitted' and old.submitted_at is not null and new.submitted_at is distinct from old.submitted_at)
  execute function private.note_check_ended();

-- The deadline something had before an admin asked for it again at night. Days that had closed by then are still judged by it.
create table private.deadlines_moved (
  item_id uuid not null references public.miss_items (id) on delete cascade,
  moved_at timestamptz not null,
  due_before timestamptz not null,
  primary key (item_id, moved_at)
);
alter table private.deadlines_moved enable row level security;
revoke all on private.deadlines_moved from public, anon, authenticated;

-- Late at night: the 9am that ends this night. Null at any other time.
create function private.night_until(p_space uuid, p_user uuid, p_at timestamptz) returns timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz text := private.member_time_zone(p_space, p_user);
  v_local timestamp := p_at at time zone v_tz;
  v_due time := coalesce((select miss_notes_due_time from public.space_settings where space_id = p_space), time '09:00');
begin
  if v_local::time < v_due then return (v_local::date + v_due) at time zone v_tz; end if;
  if p_at >= private.lock_at(p_space, p_user, v_local::date) - interval '2 hours' then return ((v_local::date + 1) + v_due) at time zone v_tz; end if;
  return null;
end $$;
revoke all on function private.night_until(uuid, uuid, timestamptz) from public, anon, authenticated;

drop function if exists pg_temp.patch(regprocedure, text, text);
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'TICKS-WHILE-CHECKED: % has changed; update this migration', p_fn;
  end if;
  execute replace(def, p_old, p_new);
end $$;

select pg_temp.patch('private.overdue_items(uuid,uuid,timestamptz)'::regprocedure,
$o$     and i.due_at <= p_at
     -- UNDO$o$,
$n$     -- TICKS-WHILE-CHECKED: by the deadline it had at that moment.
     and coalesce((select q.due_before from private.deadlines_moved q where q.item_id = i.id and q.moved_at > p_at
                    order by q.moved_at limit 1), i.due_at) <= p_at
     -- UNDO$n$);
select pg_temp.patch('private.overdue_items(uuid,uuid,timestamptz)'::regprocedure,
$o$     -- AUD2-03: a note sent on WhatsApp counts from the moment an admin confirms it, never from the tap, so a
     -- confirmation after the 11pm lock can't reach back into a day that has closed.
     and coalesce(least(case when i.submitted_via = 'whatsapp' then null else i.submitted_at end,
                    i.bailed_at, i.confirmed_at), 'infinity') > p_at
$o$,
$n$     -- TICKS-WHILE-CHECKED: a note sent on WhatsApp counts from the tap. For a moment before that rule began, it counts
     -- from an admin's confirmation (AUD2-03), so a day that closed under the old rule stays as it was.
     and coalesce(least(case when i.submitted_via = 'whatsapp'
                              and p_at < (select starts_at from private.rule_dates where rule = 'ticks_while_checked')
                             then null else i.submitted_at end,
                    i.bailed_at, i.confirmed_at), 'infinity') > p_at
     and not exists (select 1 from private.note_checks c
                      where c.item_id = i.id and c.sent_at <= p_at and p_at < c.until_at
                        and p_at >= (select starts_at from private.rule_dates where rule = 'ticks_while_checked'))
$n$);

-- Nothing overdue is ever "waiting for an admin" now, so the reminder has no line for it.
select pg_temp.patch('private.paused_line(uuid,uuid,timestamptz)'::regprocedure,
$o$  -- A WhatsApp note waiting for an admin. If Muheez decides it no longer pauses ticking, private.overdue_items stops returning
  -- it and these two lines are never reached: nothing else here says it.
  if i.status <> 'open' then
    line := 'An admin is checking your voice note. You can tick again once they confirm it.';
    return;
  end if;
$o$, '');

-- Asked again after the deadline: ticking pauses at that moment, or at 9am if it's late at night. The message says which.
select pg_temp.patch('public.review_miss_item(uuid,boolean,text)'::regprocedure,
$o$  v_item public.miss_items;
begin$o$,
$n$  v_item public.miss_items;
  v_until timestamptz;
begin$n$);
select pg_temp.patch('public.review_miss_item(uuid,boolean,text)'::regprocedure,
$o$    update public.miss_items set status = 'open', submitted_at = null, note = nullif(btrim(p_note), '') where id = p_item;$o$,
$n$    v_until := private.night_until(v_item.space_id, v_item.owner_id, private.rules_now());
    if v_until <= v_item.due_at then v_until := null; end if;            -- their own deadline is later anyway
    if v_until is not null then
      insert into private.deadlines_moved (item_id, moved_at, due_before) values (p_item, private.rules_now(), v_item.due_at)
      on conflict (item_id, moved_at) do nothing;
      -- Each "due soon" reminder goes out once: set the old ones aside, so the new deadline gets its own (as for more time, D-20).
      update public.notifications set dedupe_key = dedupe_key || ':before:' || extract(epoch from v_item.submitted_at)::text
       where space_id = v_item.space_id and user_id = v_item.owner_id and dedupe_key in ('item:' || p_item || ':6h', 'item:' || p_item || ':2h', 'item:' || p_item || ':1h');
    end if;
    update public.miss_items set status = 'open', submitted_at = null, note = nullif(btrim(p_note), ''), due_at = coalesce(v_until, due_at)
     where id = p_item;$n$);
select pg_temp.patch('public.review_miss_item(uuid,boolean,text)'::regprocedure,
$o$                       else 'An admin asked you to redo your voice note. Open it to see why.' end,$o$,
$n$                       else 'An admin asked you to redo your voice note. Open it to see why.' end
        || case when v_until is not null then (select format(' You can keep ticking until %s.', replace(lower(to_char(l, 'FMHH12:MIam')), ':00', '') || to_char(l, ' Dy FMDD Mon'))
                                                 from (select v_until at time zone private.member_time_zone(v_item.space_id, v_item.owner_id) as l) x)
                when exists (select 1 from private.overdue_items(v_item.space_id, v_item.owner_id, private.rules_now()) o where o.id = v_item.id)
                then ' Ticking is paused until you do.' else '' end,$n$);

-- The admins' evening reminder: a day no longer depends on it.
select pg_temp.patch('private.queue_whatsapp_waiting(uuid,uuid,timestamptz)'::regprocedure,
$o$    format('Waiting for you to confirm before %s.', lower(to_char(coalesce(v_lock, time '23:00'), 'FMHH12am'))),$o$,
$n$    'Find them in the group, then confirm each one or ask for it again.',$n$);

drop function pg_temp.patch(regprocedure, text, text);
