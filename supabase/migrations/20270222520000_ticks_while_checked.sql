-- TICKS-WHILE-CHECKED (Muheez, 23 Dec, #27): ticking goes on while an admin checks a WhatsApp voice note.
--
-- Until now "I sent it on WhatsApp" counted only once an admin confirmed it, so someone who sent their note on time still lost
-- the day if nobody checked before 11pm. Now it counts from the tap, as a note recorded in the app does. If an admin asks for
-- it again and its deadline has passed, ticking pauses from that moment, and never for the days before it.
-- Earlier days keep the rule they closed under. Nobody's days, coins or what they owe change when this runs.
create table if not exists private.rule_dates (
  rule text primary key,
  starts_at timestamptz not null
);
alter table private.rule_dates enable row level security;
revoke all on private.rule_dates from public, anon, authenticated;
insert into private.rule_dates (rule, starts_at) values ('ticks_while_checked', now());

-- The time a WhatsApp note was with an admin before it was asked for again, or recorded in the app instead. Without this,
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
  for each row when (old.submitted_via = 'whatsapp' and old.status = 'submitted' and old.submitted_at is not null
                     and new.submitted_at is distinct from old.submitted_at)
  execute function private.note_check_ended();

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

-- Asked again after the deadline: ticking pauses at that moment, so the message says so.
select pg_temp.patch('public.review_miss_item(uuid,boolean,text)'::regprocedure,
$o$                       else 'An admin asked you to redo your voice note. Open it to see why.' end,$o$,
$n$                       else 'An admin asked you to redo your voice note. Open it to see why.' end
        || case when exists (select 1 from private.overdue_items(v_item.space_id, v_item.owner_id, private.rules_now()) o where o.id = v_item.id)
                then ' Ticking is paused until you do.' else '' end,$n$);

-- The admins' evening reminder: a day no longer depends on it.
select pg_temp.patch('private.queue_whatsapp_waiting(uuid,uuid,timestamptz)'::regprocedure,
$o$    format('Waiting for you to confirm before %s.', lower(to_char(coalesce(v_lock, time '23:00'), 'FMHH12am'))),$o$,
$n$    'Find them in the group, then confirm each one or ask for it again.',$n$);

drop function pg_temp.patch(regprocedure, text, text);
