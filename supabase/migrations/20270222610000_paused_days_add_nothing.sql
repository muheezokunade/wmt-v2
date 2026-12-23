-- PAUSED-DAYS (Muheez, 23 Dec, #27): while ticking is paused, only the first missed day has to be paid for.
--
-- Someone who missed one day and went quiet owed another ₦5,000 and another voice note for every day after it: ₦65,000 in two
-- weeks. Now the first missed day asks for its voice notes and donation as always. The days after it that are missed because
-- ticking is still paused count as missed, and ask for nothing: no donation, no voice note, and none from the buddy.
--   * The first missed day is the one still owed for. If ticking was paused by a voice note owed to a buddy, it's the first
--     day missed because of it.
--   * Days on which only an unpaid membership fee paused ticking ask for nothing at all: they already owe the fee.
--   * Once ticking is back, the next missed day is a first one again.
--   * What anyone owes already stays, and so do days that locked before this ran.
create table if not exists private.rule_dates (rule text primary key, starts_at timestamptz not null);
insert into private.rule_dates (rule, starts_at) values ('paused_days_add_nothing', now());

-- The days that asked for nothing. Written once, so no later recount can start charging for one.
create table private.free_missed_days (
  space_id uuid not null references public.spaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  noted_at timestamptz not null default now(),
  primary key (space_id, user_id, day)
);
alter table private.free_missed_days enable row level security;
revoke all on private.free_missed_days from public, anon, authenticated;

create function private.paused_day_adds_nothing(p_space uuid, p_user uuid, p_day date, p_blocked boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_lock timestamptz := private.lock_at(p_space, p_user, p_day);
begin
  if exists (select 1 from private.free_missed_days where space_id = p_space and user_id = p_user and day = p_day) then return true; end if;
  if not p_blocked
     or v_lock < (select starts_at from private.rule_dates where rule = 'paused_days_add_nothing')
     or exists (select 1 from public.miss_items where space_id = p_space and member_id = p_user and day = p_day) then
    return false;
  end if;
  if not exists (                                                             -- only the fee paused ticking
       select 1 from private.overdue_items(p_space, p_user, v_lock) o
        where not exists (select 1 from public.subscriptions s where s.id = o.id))
     or exists (
       select 1 from private.overdue_items(p_space, p_user, v_lock) o
         join public.miss_items i on i.id = o.id
        where (i.member_id = p_user and i.day < p_day)                        -- still owed for their own earlier missed day
           or exists (select 1 from public.day_results r                      -- or the same note already cost them a day
                       where r.space_id = p_space and r.user_id = p_user and r.day < p_day and r.status = 'missed' and r.blocked
                         and private.lock_at(p_space, p_user, r.day) >=
                             coalesce((select min(q.due_before) from private.deadlines_moved q where q.item_id = i.id), i.due_at))) then
    insert into private.free_missed_days (space_id, user_id, day) values (p_space, p_user, p_day) on conflict do nothing;
    return true;
  end if;
  return false;
end $$;
revoke all on function private.paused_day_adds_nothing(uuid, uuid, date, boolean) from public, anon, authenticated;

drop function if exists pg_temp.patch(regprocedure, text, text);
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'PAUSED-DAYS: % has changed; update this migration', p_fn;
  end if;
  execute replace(def, p_old, p_new);
end $$;

select pg_temp.patch('private.close_member_day(uuid,uuid,date)'::regprocedure,
$o$  perform private.sync_miss_items(p_space, p_user, p_day, v_status = 'missed', v_buddy);
$o$,
$n$  -- PAUSED-DAYS: a later day of the same pause asks for nothing.
  if v_status <> 'missed' or not private.paused_day_adds_nothing(p_space, p_user, p_day, v_blocked) then
    perform private.sync_miss_items(p_space, p_user, p_day, v_status = 'missed', v_buddy);
  end if;
$n$);

drop function pg_temp.patch(regprocedure, text, text);
