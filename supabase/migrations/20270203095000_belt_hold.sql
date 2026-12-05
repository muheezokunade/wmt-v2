-- Dec-45 (Muheez, 5 Dec): hold the old belt at the switch. The first full dry run showed 33
-- members promoted by the move (32 White -> Yellow, 1 White -> Green, 5 Yellow -> Green): v2 gives
-- belts by XP alone, and migrated history earns XP (decision 1), while the old app's evaluation
-- also asked for over 80% in the last 30 days with no defaults.
--
-- So each moved member is held at the belt they had in the old app: while the move runs, no belt
-- above it is written (their XP is kept). Their first XP after the switch, from living WMT, lifts
-- the hold, and from then on G-04's rule applies as for everyone (the belt their XP has earned).

create table private.belt_holds (
  space_id     uuid not null references public.spaces (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  max_rank     smallint not null check (max_rank between 0 and 5),
  held_at      timestamptz not null default now(),
  released_at  timestamptz,                    -- their first live XP after the switch
  primary key (space_id, user_id)
);
alter table private.belt_holds enable row level security;
revoke all on private.belt_holds from public, anon, authenticated;

-- Every line the member's XP has crossed becomes a reached belt, once, up to a hold while the move
-- runs. Live XP (outside the move) lifts the hold.
create or replace function private.promote_belts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hold smallint;
  v_max smallint := 5;
begin
  if tg_op = 'UPDATE' and new.xp <= old.xp then return null; end if;
  select h.max_rank into v_hold from private.belt_holds h
   where h.space_id = new.space_id and h.user_id = new.user_id and h.released_at is null;
  if v_hold is not null then
    if coalesce(current_setting('wmt.migrating', true), '') = 'on' then
      v_max := v_hold;   -- the move: no higher than the old app's belt
    else
      update private.belt_holds set released_at = private.rules_now()
       where space_id = new.space_id and user_id = new.user_id;
    end if;
  end if;
  insert into public.member_belts (space_id, user_id, belt, rank, xp_at, reached_at, seen_at)
  select new.space_id, new.user_id, l.belt, l.rank, new.xp, private.rules_now(),
         case when l.rank = 0 then private.rules_now() end
    from private.belt_lines() l
   where l.xp <= new.xp and l.rank <= v_max
  on conflict do nothing;
  return null;
end;
$$;

-- The move's history step, with the hold: the steps themselves are unchanged (renamed).
alter function migration.run_history(text, date) rename to run_history_steps;

create function migration.run_history(p_email text default null, p_cutover date default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_held integer;
  r jsonb;
begin
  -- The belt each moved member held in the old app (its latest evaluation), White if none.
  insert into private.belt_holds (space_id, user_id, max_rank)
  select v_space, im.new_id,
         coalesce((select l.rank from migration.old_belt_history b
                     join private.belt_lines() l on l.belt = lower(split_part(b.to_belt, ' ', 1))
                    where b.user_id = u.id
                    order by b.evaluation_date desc nulls last, b.created_at desc nulls last limit 1), 0)
    from migration.old_users u
    join migration.id_map im on im.old_table = 'users' and im.old_id = u.id::text
   where p_email is null or lower(u.email) = lower(p_email)
  on conflict (space_id, user_id) do nothing;   -- a hold already lifted stays lifted
  get diagnostics v_held = row_count;

  perform set_config('wmt.migrating', 'on', true);
  r := migration.run_history_steps(p_email, p_cutover);
  perform set_config('wmt.migrating', 'off', true);
  return r || jsonb_build_object('belts_held', v_held);
end;
$$;

revoke execute on function private.promote_belts(), migration.run_history(text, date), migration.run_history_steps(text, date)
  from public, anon, authenticated;
