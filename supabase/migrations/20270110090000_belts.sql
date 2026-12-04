-- G-04: belts by XP (07 C10, C11; DEC-13). White 0, Yellow 1,000, Green 4,000, Blue 9,000, Brown
-- 18,000, Black 36,000. Promotion happens the moment total XP crosses a line (a trigger on
-- member_stats), with a celebration on Today (the one allowed popup) until the member has seen
-- it. No demotion: a reached belt is a row that is never removed, so a corrected day that lowers
-- XP never takes a belt away. Certificates come with G-06.

create table public.member_belts (
  space_id    uuid not null references public.spaces (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  belt        text not null check (belt in ('white', 'yellow', 'green', 'blue', 'brown', 'black')),
  rank        smallint not null check (rank between 0 and 5),
  xp_at       integer not null,                  -- total XP when it was reached
  reached_at  timestamptz not null default now(),
  seen_at     timestamptz,                       -- the member has seen the celebration
  primary key (space_id, user_id, belt)
);

alter table public.member_belts enable row level security;
revoke all on public.member_belts from public, anon, authenticated;
grant select on public.member_belts to authenticated;
create policy member_belts_select on public.member_belts for select to authenticated
  using (user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));

-- The belt lines (C10).
create function private.belt_lines()
returns table (belt text, rank smallint, xp integer)
language sql
immutable
set search_path = ''
as $$
  values ('white', 0::smallint, 0), ('yellow', 1::smallint, 1000), ('green', 2::smallint, 4000),
         ('blue', 3::smallint, 9000), ('brown', 4::smallint, 18000), ('black', 5::smallint, 36000)
$$;

-- Every line the member's XP has crossed becomes a reached belt, once. White needs no celebration.
create function private.promote_belts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.xp <= old.xp then return null; end if;
  insert into public.member_belts (space_id, user_id, belt, rank, xp_at, reached_at, seen_at)
  select new.space_id, new.user_id, l.belt, l.rank, new.xp, private.rules_now(),
         case when l.rank = 0 then private.rules_now() end
    from private.belt_lines() l
   where l.xp <= new.xp
  on conflict do nothing;
  return null;
end;
$$;
create trigger member_stats_belts after insert or update of xp on public.member_stats
  for each row execute function private.promote_belts();

-- The member's belt (the highest reached, never lower), and one not yet celebrated, if any.
create function public.my_belt(p_space uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.is_member(p_space) then jsonb_build_object(
    'belt', coalesce((select belt from public.member_belts
                       where space_id = p_space and user_id = private.current_user_id() order by rank desc limit 1), 'white'),
    'unseen', (select jsonb_build_object('belt', belt, 'reached_at', reached_at) from public.member_belts
                where space_id = p_space and user_id = private.current_user_id() and seen_at is null and rank > 0
                order by rank desc limit 1)) end
$$;

-- The celebration was seen (for that belt and any lower one still waiting).
create function public.mark_belt_seen(p_space uuid, p_belt text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.member_belts b set seen_at = private.rules_now()
   where b.space_id = p_space and b.user_id = private.current_user_id() and b.seen_at is null
     and b.rank <= (select l.rank from private.belt_lines() l where l.belt = p_belt)
$$;

revoke execute on function private.belt_lines(), private.promote_belts() from public, anon, authenticated;
revoke execute on function public.my_belt(uuid), public.mark_belt_seen(uuid, text) from public, anon;
grant execute on function public.my_belt(uuid), public.mark_belt_seen(uuid, text) to authenticated;

-- Members who already have XP: their belts, already seen (no burst of old celebrations).
insert into public.member_belts (space_id, user_id, belt, rank, xp_at, reached_at, seen_at)
select m.space_id, m.user_id, l.belt, l.rank, m.xp, now(), now()
  from public.member_stats m join private.belt_lines() l on l.xp <= m.xp
on conflict do nothing;
