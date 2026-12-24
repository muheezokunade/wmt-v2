-- ADMIN-WAITING (Muheez, 24 Dec; Reviewer, #830): what waits on an admin is counted once, here, so Admin home and the 9pm notice
-- give the same things and the same numbers at the same minute.
--   * "No buddy": active members in a family with no buddy, counted so an admin can bring the number to zero. Someone on a full
--     pause, or with nobody left in their family to pair with (buddies are the same gender, DEC-25), is counted apart.
--   * The 9pm notice to the owner and admins counts everything waiting on them, and says nothing when nothing waits.
-- No table changes. Admin home reads public.admin_waiting(); the notice uses private.admin_waiting().

-- 1. A full pause today: an approved all-actions request, or a pause booked before. The same rule as family_space's "On pause".
create function private.on_full_pause(p_space uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.pauses pz
                  where pz.space_id = p_space and pz.user_id = p_user and pz.cancelled_at is null
                    and private.member_date(p_space, p_user) between pz.start_day and pz.end_day);
$$;
revoke execute on function private.on_full_pause(uuid, uuid) from public, anon, authenticated;

-- 2. Who has no buddy, and why. One row per active member in a family with no buddy:
--    'paused' (a full pause today), 'alone' (nobody else in the family can be paired with them now) or 'pair' (they can be paired now).
create function private.no_buddy(p_space uuid)
returns table (user_id uuid, family_id uuid, why text)
language sql
stable
security definer
set search_path = ''
as $$
  with free as (
    select m.user_id, private.current_family(m.user_id, p_space) as family_id, p.gender,
           private.on_full_pause(p_space, m.user_id) as paused
      from public.memberships m
      join public.profiles p on p.id = m.user_id
     where m.space_id = p_space and m.status = 'active'
       and private.current_family(m.user_id, p_space) is not null
       and private.current_buddy(p_space, m.user_id) is null
  )
  select f.user_id, f.family_id,
         case when f.paused then 'paused'
              when f.gender is not null and exists (select 1 from free o where o.family_id = f.family_id and o.user_id <> f.user_id
                                                      and not o.paused and o.gender = f.gender) then 'pair'
              -- No gender yet: an admin can set it, and then pair them. That is theirs to do, so it counts.
              when f.gender is null then 'pair'
              else 'alone' end
    from free f;
$$;
revoke execute on function private.no_buddy(uuid) from public, anon, authenticated;

-- 3. Everything waiting on this admin, as Admin home's "Needs you" shows it. Null for what isn't theirs (the shop while it's shut,
--    requests for more time for anyone but the owner).
create function private.admin_waiting(p_space uuid, p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with who as (
    select m.role = 'owner' as owner from public.memberships m
     where m.space_id = p_space and m.user_id = p_user and m.status = 'active' and m.role in ('owner', 'admin')
  ), buddies as (
    select count(*) filter (where why = 'pair')::int as pair, count(*) filter (where why = 'paused')::int as paused,
           count(*) filter (where why = 'alone')::int as alone
      from private.no_buddy(p_space)
  )
  select jsonb_build_object(
    -- Reported posts and family messages nobody has looked at, exactly as community_review_queue (Moderation) lists them since
    -- 470000, up to its 50: a row that says 1 opens on 1.
    'reports', least(50,
               (select count(distinct p.id) from public.community_posts p join public.community_reports r on r.post_id = p.id
                  join public.profiles a on a.id = p.author_id
                 where p.space_id = p_space and p.hidden_at is null and r.reviewed_at is null)
             + (select count(distinct m.id) from public.family_posts m join public.family_reports r on r.message_id = m.id
                  join public.profiles a on a.id = m.author_id join public.buddy_families f on f.id = m.family_id
                 where m.space_id = p_space and m.hidden_at is null and r.reviewed_at is null)),
    -- An admin can't confirm their own (review_miss_item), so theirs isn't counted for them.
    'missed', (select count(*) from public.miss_items i where i.space_id = p_space and i.status = 'submitted' and i.owner_id <> p_user),
    'extensions', case when (select owner from who) then
                    (select count(*) from public.extension_requests e where e.space_id = p_space and e.status = 'pending') end,
    'requests', (select count(*) from public.pause_requests r where r.space_id = p_space and r.status = 'waiting')
              + (select count(*) from public.action_requests r where r.space_id = p_space and r.status = 'waiting'),
    -- LAUNCH-EVENING: members with no family, only where the group uses families. Those who run the group aren't counted.
    'no_family', case when (select s.slug = 'wmt' from public.spaces s where s.id = p_space)
                        or exists (select 1 from public.memberships m where m.space_id = p_space and m.status = 'active'
                                     and private.current_family(m.user_id, p_space) is not null)
                      then (select count(*) from public.memberships m where m.space_id = p_space and m.status = 'active'
                              and m.role not in ('owner', 'admin') and private.current_family(m.user_id, p_space) is null)
                      else 0 end,
    'no_buddy', (select pair from buddies),
    'no_buddy_paused', (select paused from buddies),
    'no_buddy_alone', (select alone from buddies),
    'problems', (select count(*) from public.problem_reports r where r.space_id = p_space and r.handled_at is null),
    'shop', case when public.feature_enabled('coin_shop', p_space) then
              (select count(*) from public.shop_redemptions r where r.space_id = p_space and r.status = 'requested') end
  )
  where exists (select 1 from who);
$$;
revoke execute on function private.admin_waiting(uuid, uuid) from public, anon, authenticated;

create function public.admin_waiting(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin(p_space);
  return private.admin_waiting(p_space, private.current_user_id());
end;
$$;
revoke execute on function public.admin_waiting(uuid) from public, anon;
grant execute on function public.admin_waiting(uuid) to authenticated;

-- 4. Members shows who is on a full pause, so its "No buddy" list can say so.
do $$
declare
  def text := pg_get_functiondef('public.admin_members(uuid)'::regprocedure);
  old text := 'as pardon_reviewer,';
begin
  if position(old in def) = 0 then raise exception 'ADMIN-WAITING: admin_members has changed; update this migration'; end if;
  execute replace(def, old, old || E'\n               private.on_full_pause(p_space, m.user_id) as paused,');
end $$;

-- 5. The 9pm notice: everything waiting, in Admin home's words and order, or nothing. The topic stays voice_notes_waiting, so
--    whoever turned it off keeps it off.
create or replace function private.queue_whatsapp_waiting(p_space uuid, p_user uuid, p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_local timestamp;
  v_counts jsonb;
  v_lines text[] := '{}';
  v_room boolean := true;
  v_total integer := 0;
  v_part record;
begin
  if not exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = p_user
                   and m.status = 'active' and m.role in ('owner', 'admin')) then
    return 0;
  end if;
  select coalesce(c.default_time_zone, 'Africa/Lagos') into v_tz from public.space_settings c where c.space_id = p_space;
  v_local := p_now at time zone coalesce(v_tz, 'Africa/Lagos');
  -- From 21:00 in the Space's time, until midnight.
  if v_local::time < time '21:00' then return 0; end if;
  v_counts := private.admin_waiting(p_space, p_user);
  if v_counts is null then return 0; end if;
  for v_part in
    select n, label from (values
      (1, 'reports', 'reported post or message', 'reported posts and messages'),
      (2, 'missed', 'voice note or proof to confirm', 'voice notes and proofs to confirm'),
      (3, 'extensions', 'request for more time', 'requests for more time'),
      (4, 'requests', 'pause or action change', 'pauses and action changes'),
      (5, 'no_family', 'member with no family', 'members with no family'),
      (6, 'no_buddy', 'member with no buddy', 'members with no buddy'),
      (7, 'problems', 'problem reported', 'problems reported'),
      (8, 'shop', 'shop request', 'shop requests')
    ) as parts(place, key, one, many)
    cross join lateral (select coalesce((v_counts ->> parts.key)::int, 0) as n) c
    cross join lateral (select case when c.n = 1 then parts.one else parts.many end as label) l
    where c.n > 0
    order by parts.place
  loop
    v_total := v_total + v_part.n;
    -- The body holds 200 characters. Parts go in their order and stop at the first that doesn't fit whole, so the most
    -- urgent come first and nothing is cut mid-word; the title still gives the full total.
    if v_room and char_length(array_to_string(v_lines || format('%s %s', v_part.n, v_part.label), ' · ') || '.') <= 200 then
      v_lines := v_lines || format('%s %s', v_part.n, v_part.label);
    else
      v_room := false;
    end if;
  end loop;
  if v_total = 0 then return 0; end if;
  perform private.queue_notification(p_space, p_user, 'system',
    left(format('%s thing%s waiting for you', v_total, case when v_total = 1 then ' is' else 's are' end), 80),
    left(array_to_string(v_lines, ' · ') || '.', 200),
    '/admin', 'wa-waiting:' || v_local::date, false, 'voice_notes_waiting');
  return 1;
end;
$$;
revoke execute on function private.queue_whatsapp_waiting(uuid, uuid, timestamptz) from public, anon, authenticated;
