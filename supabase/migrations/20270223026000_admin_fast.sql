-- ADMIN-FAST (Reviewer, #830 29 Dec 16:13; after 11 January, local until then): the Members list took 3.2 s with 1,000
-- members and the admin's waiting list 0.4 s, both growing faster than the members do. For every member they called
-- private.member_date, private.current_family and private.current_buddy (each working out the member's time zone again),
-- and the Members list read every tick a member had ever made to find their latest one.
--
-- 1. Three helpers give the same answers as those, for the whole space at once:
--      private.member_days(space)       each member's member_date (the space's rule) and member_today (their own zone),
--                                       with profile_time_zone's and member_time_zone's own rules: a moved time zone from
--                                       its date, the space's zone or the member's, Africa/Lagos when there's none;
--      private.current_families(space)  current_family's rule, with those dates;
--      private.current_buddies(space)   current_buddy's rule, with those dates.
--    public.admin_members, private.admin_waiting and private.no_buddy use them, changed in place (each text checked to
--    appear exactly once), so updates waiting to change other parts of them keep theirs. The Members list also sorts by
--    user id last, so people with the same first name keep one order.
-- 2. An index on task_days (owner_id, ticked_at), for the Members list's "quiet for N days": the latest tick is one look.
--
-- Times (scripts/perf, 1,000 made-up members, 90 days with the five prayers, the earlier updates in, median of three):
--   the Members list: 2.99 s, now 0.34 s (2.3 s with the helpers alone: the index is most of it)
--   the waiting list: 0.27 s, now 0.15 s
-- The index: 16 MB at 1.27 million ticks, as big as task_days_owner_day_idx; writing 20,000 ticks took 270-339 ms with it
-- and 251-304 ms without (within the noise: at most a couple of microseconds a tick).
--
-- The same answer: supabase/tests/database/admin_fast.test.sql, and scripts/perf/admin-fast-compare.sql compares the
-- whole of both lists before and after. Undo: scripts/oneoff/2027-01-admin-fast-undo.sql.

create function private.member_days(p_space uuid)
returns table (user_id uuid, today date, own_today date)
language sql
stable security definer
set search_path = ''
as $$
  -- today: private.member_date(p_space, user); own_today: private.member_today(user). The same arithmetic, once for all.
  select m.user_id,
         (n.now at time zone coalesce((select case when s.use_member_time_zone then z.tz else s.default_time_zone end
                                         from public.space_settings s where s.space_id = p_space), z.tz))::date,
         (n.now at time zone z.tz)::date
    from public.memberships m
    cross join (select private.rules_now() as now) n
    left join public.profiles p on p.id = m.user_id
    cross join lateral (
      select coalesce(case when p.time_zone_next is not null
                                and (n.now at time zone p.time_zone)::date >= p.time_zone_from
                                and (n.now at time zone p.time_zone_next)::date >= p.time_zone_from
                           then p.time_zone_next else p.time_zone end,
                      'Africa/Lagos') as tz) z
   where m.space_id = p_space
$$;
revoke all on function private.member_days(uuid) from public, anon, authenticated;

create function private.current_families(p_space uuid)
returns table (user_id uuid, family_id uuid)
language sql
stable security definer
set search_path = ''
as $$
  -- private.current_family(user, p_space) for every member of the space.
  select d.user_id,
         (select f.family_id from public.buddy_family_members f
           where f.user_id = d.user_id and f.space_id = p_space
             and f.joined_on <= d.own_today and (f.left_on is null or f.left_on > d.own_today)
             and m.status = 'active'
           limit 1)
    from private.member_days(p_space) d
    join public.memberships m on m.space_id = p_space and m.user_id = d.user_id
$$;
revoke all on function private.current_families(uuid) from public, anon, authenticated;

create function private.current_buddies(p_space uuid)
returns table (user_id uuid, buddy_id uuid)
language sql
stable security definer
set search_path = ''
as $$
  -- private.current_buddy(p_space, user) for every member of the space.
  select d.user_id,
         (select case when b.member_a = d.user_id then b.member_b else b.member_a end
            from public.buddy_pairs b
           where b.space_id = p_space and b.kind = 'buddy' and d.user_id in (b.member_a, b.member_b)
             and b.started_on <= d.today and (b.ended_on is null or d.today < b.ended_on)
           order by b.started_on desc limit 1)
    from private.member_days(p_space) d
$$;
revoke all on function private.current_buddies(uuid) from public, anon, authenticated;

create index if not exists task_days_owner_ticked on public.task_days (owner_id, ticked_at);

create function pg_temp.af_patch(p_fn regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
begin
  if v_n <> 1 then
    raise exception 'ADMIN-FAST: % has changed (found % times): %', p_fn, v_n, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- The Members list.
select pg_temp.af_patch('public.admin_members(uuid, boolean)',
$o$          cross join lateral (select private.member_date(p_space, m.user_id) as today offset 0) d
          left join public.buddy_families f on f.id = private.current_family(m.user_id, p_space)
          left join public.profiles b on b.id = private.current_buddy(p_space, m.user_id)
$o$,
$n$          -- ADMIN-FAST: each member's date, family and buddy for the whole space at once.
          join private.member_days(p_space) d on d.user_id = m.user_id
          left join private.current_families(p_space) cf on cf.user_id = m.user_id
          left join public.buddy_families f on f.id = cf.family_id
          left join private.current_buddies(p_space) cb on cb.user_id = m.user_id
          left join public.profiles b on b.id = cb.buddy_id
$n$);

-- The Members list's order: people with the same first name in a fixed order (Reviewer, 17:22), by user id last.
select pg_temp.af_patch('public.admin_members(uuid, boolean)',
$o$    select jsonb_agg(row_to_json(x)::jsonb - 'sort_key' order by x.sort_key, x.first_name nulls last)
$o$,
$n$    select jsonb_agg(row_to_json(x)::jsonb - 'sort_key' order by x.sort_key, x.first_name nulls last, x.user_id)
$n$);

-- Who has no buddy.
select pg_temp.af_patch('private.no_buddy(uuid)',
$o$    select m.user_id, private.current_family(m.user_id, p_space) as family_id, p.gender,
           private.on_full_pause(p_space, m.user_id) as paused
      from public.memberships m
      join public.profiles p on p.id = m.user_id
     where m.space_id = p_space and m.status = 'active'
       and (private.current_family(m.user_id, p_space) is not null or m.solo_since is not null) -- SOLO
       and private.current_buddy(p_space, m.user_id) is null
$o$,
$n$    select m.user_id, cf.family_id, p.gender,
           private.on_full_pause(p_space, m.user_id) as paused
      from public.memberships m
      join public.profiles p on p.id = m.user_id
      -- ADMIN-FAST: family and buddy for the whole space at once.
      join private.current_families(p_space) cf on cf.user_id = m.user_id
      join private.current_buddies(p_space) cb on cb.user_id = m.user_id
     where m.space_id = p_space and m.status = 'active'
       and (cf.family_id is not null or m.solo_since is not null) -- SOLO
       and cb.buddy_id is null
$n$);

-- The waiting list's "no family".
select pg_temp.af_patch('private.admin_waiting(uuid, uuid)',
$o$                        or exists (select 1 from public.memberships m where m.space_id = p_space and m.status = 'active'
                                     and private.current_family(m.user_id, p_space) is not null)
                      then (select count(*) from public.memberships m where m.space_id = p_space and m.status = 'active'
                              and m.role not in ('owner', 'admin') and private.current_family(m.user_id, p_space) is null
$o$,
$n$                        or exists (select 1 from private.current_families(p_space) cf where cf.family_id is not null)  -- ADMIN-FAST
                      then (select count(*) from public.memberships m join private.current_families(p_space) cf on cf.user_id = m.user_id
                             where m.space_id = p_space and m.status = 'active'
                              and m.role not in ('owner', 'admin') and cf.family_id is null
$n$);

drop function pg_temp.af_patch(regprocedure, text, text);
