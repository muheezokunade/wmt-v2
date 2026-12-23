-- RULES-FIRST (#27, Claude 9's walk-through, 22 Dec): someone who signed up and put the welcome off had accepted nothing,
-- yet their days closed as missed and they owed a voice note and a donation. Now nothing counts until they accept the rules.
-- Day 1 is the day after, on their own clock, as it is for someone who accepts on the day they join.
--
-- Only for people who come in through sign-up (private.join_membership: an invite, or Join while a season is open).
-- Members moved from the old app follow its rules already, and one who never opens the new welcome keeps counting.
-- Days already closed stay as they are.

-- One row for each sign-up. No row: every day counts, as before.
create table private.rules_first (
  space_id uuid not null references public.spaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  since date not null,   -- the first day that waits. An earlier time in the same group stays as it was.
  first_day date,        -- Day 1: the day after they accepted. Null until then.
  primary key (space_id, user_id)
);
alter table private.rules_first enable row level security;
revoke all on private.rules_first from public, anon, authenticated;

-- Stored as a date when they accept, so a new time zone or a later version of the rules can't move Day 1.
create function private.counts_on(p_space uuid, p_user uuid, p_day date)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select not exists (
    select 1 from private.rules_first r
     where r.space_id = p_space and r.user_id = p_user
       and p_day >= r.since and p_day < coalesce(r.first_day, 'infinity')
       -- Signed up first, moved from the old app later.
       and not exists (select 1 from public.onboarding o
                        where o.space_id = p_space and o.user_id = p_user and o.from_old_app))
$$;
revoke all on function private.counts_on(uuid, uuid, date) from public, anon, authenticated;

create function private.rules_accepted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update private.rules_first set first_day = private.member_date(new.space_id, new.user_id) + 1
   where space_id = new.space_id and user_id = new.user_id and first_day is null;
  return null;
end;
$$;
revoke all on function private.rules_accepted() from public, anon, authenticated;
create trigger covenant_acceptances_day_one after insert on public.covenant_acceptances
  for each row execute function private.rules_accepted();

-- The functions this touches, patched in place: each keeps everything later migrations gave it.
-- Every migration of one update runs in the same session, so a helper another left behind would clash (CI, 23 Dec).
drop function if exists pg_temp.patch(regprocedure, text, text);
drop function if exists pg_temp.patch(regprocedure, text, text, integer);
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'RULES-FIRST: % has changed; update this migration', p_fn;
  end if;
  execute replace(def, p_old, p_new);
end $$;

-- Signing up: days wait, unless they accepted this group's rules in an earlier stay.
select pg_temp.patch('private.join_membership(uuid,uuid,public.space_role,jsonb,text,text)'::regprocedure,
$o$  insert into public.audit_log ($o$,
$n$  -- RULES-FIRST: nothing counts until they accept the rules.
  if not exists (select 1 from public.covenant_acceptances where space_id = p_space and user_id = p_user) then
    insert into private.rules_first (space_id, user_id, since)
    values (p_space, p_user, private.member_date(p_space, p_user))
    on conflict (space_id, user_id) do nothing;
  end if;

  insert into public.audit_log ($n$);

-- What a day asks for: nothing to tick, so nothing to miss, no reminders, and no free trial started.
select pg_temp.patch('private.tasks_on(uuid,uuid,date)'::regprocedure,
$o$     and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
$o$,
$n$     and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
     and (select private.counts_on(p_space, p_user, p_day))   -- RULES-FIRST
$n$);
select pg_temp.patch('private.bonus_on(uuid,uuid,date)'::regprocedure,
$o$     and private.taraweeh_night(p_day)
$o$,
$n$     and private.taraweeh_night(p_day)
     and (select private.counts_on(p_space, p_user, p_day))   -- RULES-FIRST
$n$);

-- Closing the day: in a group with a fee from the start, the unpaid fee alone made an empty day a missed one.
select pg_temp.patch('private.close_member_day(uuid,uuid,date)'::regprocedure,
$o$    v_status := 'leave';
  else
$o$,
$n$    v_status := 'leave';
  elsif not private.counts_on(p_space, p_user, p_day) then
    v_status := 'no_tasks';                                  -- RULES-FIRST
  else
$n$);

-- A buddy who hasn't accepted the rules owes no voice note for the other's missed day (as for a buddy on leave).
select pg_temp.patch('private.sync_miss_items(uuid,uuid,date,boolean,uuid)'::regprocedure,
$o$  if coalesce(s.miss_buddy_note, true) and p_buddy is not null
$o$,
$n$  if coalesce(s.miss_buddy_note, true) and p_buddy is not null
     and private.counts_on(p_space, p_buddy, p_day + 1)      -- RULES-FIRST
$n$);

-- Today says why there is nothing to tick, instead of "Your first day starts tomorrow".
select pg_temp.patch('public.my_day(uuid)'::regprocedure,
$o$    'family', v_family,$o$,
$n$    'family', v_family,
    'rules_first', not private.counts_on(p_space, v_user, v_day + 1),$n$);
drop function pg_temp.patch(regprocedure, text, text);

-- Anyone who signed up before this, hasn't accepted and has never ticked anything waits too, from their first day not
-- closed yet. Somebody already ticking is left alone.
insert into private.rules_first (space_id, user_id, since)
select m.space_id, m.user_id,
       greatest(private.member_date(m.space_id, m.user_id),
                (select max(r.day) + 1 from public.day_results r where r.space_id = m.space_id and r.user_id = m.user_id))
  from public.memberships m
 where m.status = 'active'
   and exists (select 1 from public.audit_log a where a.space_id = m.space_id and a.target_id = m.id and a.action = 'membership.join')
   and not exists (select 1 from public.covenant_acceptances c where c.space_id = m.space_id and c.user_id = m.user_id)
   and not exists (select 1 from public.onboarding o where o.space_id = m.space_id and o.user_id = m.user_id and o.from_old_app)
   and not exists (select 1 from public.task_days d where d.space_id = m.space_id and d.owner_id = m.user_id);
