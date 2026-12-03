-- A-02: the admin Members screen (07 C21; canvas AdminMembers) and moving a member between
-- families (C8). Families, buddies (DEC-25), the pardon panel (DEC-18) and free days (DEC-17)
-- already have their admin RPCs (D-07, D-06, D-05); this adds the one read the screen needs and
-- an atomic, audited move with a reason.

-- Everyone in the Space with what an admin needs at a glance. Owners and admins only.
-- status: inactive (left or removed), blocked (an overdue missed-day item or a blocked fee),
-- at_risk (3 or more missed days in the last 7; blocked days count as missed, DEC-21),
-- quiet (no tick for 3 days), else on_track.
create function public.admin_members(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := private.rules_now();
begin
  perform private.require_admin(p_space);
  return coalesce((
    select jsonb_agg(row_to_json(x)::jsonb - 'sort_key' order by x.sort_key, x.first_name nulls last)
      from (
        select m.user_id, p.first_name, p.gender, u.email, m.role, m.status as membership_status,
               m.created_at as joined_at, p.time_zone,
               f.id as family_id, f.name as family_name,
               b.id as buddy_id, b.first_name as buddy_name,
               r.avg7, r.missed7, blk.blocked, q.quiet_days,
               coalesce(st.xp, 0) as xp, coalesce(st.coins, 0) as coins, coalesce(st.streak, 0) as streak,
               case when m.status = 'active' then private.leave_left(p_space, m.user_id, date_trunc('month', d.today)::date) end as leave_left,
               sub.status as subscription_status, sub.trial_ends_at, sub.current_period_end, sub.grace_ends_at,
               exists (select 1 from public.pardon_reviewers pr where pr.space_id = p_space and pr.user_id = m.user_id and pr.active) as pardon_reviewer,
               case when m.status <> 'active' then 'inactive'
                    when blk.blocked then 'blocked'
                    when r.missed7 >= 3 then 'at_risk'
                    when q.quiet_days >= 3 then 'quiet'
                    else 'on_track' end as status,
               case when m.status <> 'active' then 5 when blk.blocked then 1 when r.missed7 >= 3 then 0
                    when q.quiet_days >= 3 then 2 else 3 end as sort_key
          from public.memberships m
          join public.profiles p on p.id = m.user_id
          left join auth.users u on u.id = m.user_id
          cross join lateral (select private.member_date(p_space, m.user_id) as today) d
          left join public.buddy_families f on f.id = private.current_family(m.user_id, p_space)
          left join public.profiles b on b.id = private.current_buddy(p_space, m.user_id)
          left join public.member_stats st on st.space_id = p_space and st.user_id = m.user_id
          cross join lateral (
            select floor(avg(dr.pct) filter (where dr.status in ('perfect', 'met', 'missed')))::int as avg7,
                   count(*) filter (where dr.status = 'missed')::int as missed7
              from public.day_results dr
             where dr.space_id = p_space and dr.user_id = m.user_id and dr.day >= d.today - 7 and dr.day < d.today) r
          cross join lateral (
            select exists (select 1 from private.overdue_items(p_space, m.user_id, v_now))
                   or exists (select 1 from public.subscriptions s where s.space_id = p_space and s.user_id = m.user_id
                                and s.status = 'blocked' and s.ended_at is null) as blocked) blk
          cross join lateral (
            select floor(extract(epoch from v_now - coalesce(
                     (select max(td.ticked_at) from public.task_days td where td.space_id = p_space and td.owner_id = m.user_id),
                     m.created_at)) / 86400)::int as quiet_days) q
          left join lateral (
            select s.status, s.trial_ends_at, s.current_period_end, s.grace_ends_at
              from public.subscriptions s
             where s.space_id = p_space and s.user_id = m.user_id
             order by (s.ended_at is null) desc, s.created_at desc limit 1) sub on true
         where m.space_id = p_space
      ) x), '[]'::jsonb);
end;
$$;

-- Moves a member to another family: they leave the old one and join the new one tomorrow (C8:
-- the old family keeps access until the end of today), their buddy pairs end, and the move and
-- its reason go to the audit log. One call, so a member is never in no family or in two.
create function public.move_family_member(p_user uuid, p_to uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_space uuid;
  v_from uuid;
  v_tomorrow date := private.member_today(p_user) + 1;
begin
  select space_id into v_space from public.buddy_families where id = p_to and archived_at is null;
  if v_space is null then raise exception 'family_not_found' using errcode = 'P0001'; end if;
  perform private.require_admin(v_space);
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_needed' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.memberships where space_id = v_space and user_id = p_user and status = 'active') then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;
  select family_id into v_from from public.buddy_family_members
   where space_id = v_space and user_id = p_user and left_on is null;
  if v_from = p_to then raise exception 'already_in_that_family' using errcode = 'P0001'; end if;
  if (select count(*) from public.buddy_family_members where family_id = p_to and left_on is null) >= 10 then
    raise exception 'family_full' using errcode = 'P0001';
  end if;

  if v_from is not null then
    -- A move made earlier today hasn't started yet: undo it rather than end it.
    delete from public.buddy_family_members
     where space_id = v_space and user_id = p_user and left_on is null and joined_on >= v_tomorrow;
    update public.buddy_family_members set left_on = v_tomorrow
     where space_id = v_space and user_id = p_user and left_on is null;
    delete from public.buddy_pairs
     where family_id = v_from and ended_on is null and started_on >= v_tomorrow and p_user in (member_a, member_b);
    update public.buddy_pairs set ended_on = v_tomorrow
     where family_id = v_from and ended_on is null and p_user in (member_a, member_b);
  end if;

  insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
  values (v_space, p_to, p_user, v_tomorrow);
  perform private.family_audit(v_space, 'family.move_member', p_to,
    jsonb_build_object('user_id', p_user, 'from', v_from, 'to', p_to, 'reason', btrim(p_reason)));
end;
$$;

revoke execute on function public.admin_members(uuid), public.move_family_member(uuid, uuid, text) from public, anon;
grant execute on function public.admin_members(uuid), public.move_family_member(uuid, uuid, text) to authenticated;
