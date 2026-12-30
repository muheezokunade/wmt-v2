-- private.admin_waiting(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222790000_admin_waiting.sql
--   20270222890000_first_day.sql
--   20270222920000_solo.sql
--   20270222997000_coach_reports.sql

CREATE OR REPLACE FUNCTION private.admin_waiting(p_space uuid, p_user uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
                              and m.role not in ('owner', 'admin') and private.current_family(m.user_id, p_space) is null
                              and private.set_up(p_space, m.user_id) and m.solo_since is null)   -- NEWCOMERS; SOLO
                      else 0 end,
    'not_set_up', (select count(*) from public.memberships m where m.space_id = p_space and m.status = 'active'
                     and m.role not in ('owner', 'admin') and not private.set_up(p_space, m.user_id)),   -- NEWCOMERS
    'no_buddy', (select pair from buddies),
    'no_buddy_paused', (select paused from buddies),
    'no_buddy_alone', (select alone from buddies),
    'problems', (select count(*) from public.problem_reports r where r.space_id = p_space and r.handled_at is null)
              + case when (select owner from who) and public.feature_enabled('coach_report', p_space)
                     then (select count(*) from public.coach_reports c where c.space_id = p_space and c.handled_at is null) else 0 end,
    'shop', case when public.feature_enabled('coin_shop', p_space) then
              (select count(*) from public.shop_redemptions r where r.space_id = p_space and r.status = 'requested') end
  )
  where exists (select 1 from who);
$function$;
