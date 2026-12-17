-- D-05, Muheez's answer of 16 Dec (#27): while a pardon request is open for a day, that day's deadlines
-- don't block the member's ticking. She keeps ticking until the panel decides.
--   * Refused or expired: what is past due blocks from the decision on, never before it. A lock that
--     passed while the request was open stays as it was judged then.
--   * Granted: close_member_day voids the day's items, as before.
--   * Only what the member herself owes for that day is held. Her buddy's own note, an item from
--     another day and an unpaid membership still block.
-- Judged at p_at, so a tick made offline is judged by the moment it was made (DEC-22).
-- Otherwise as PAY-04 left it; the grants are unchanged.
create or replace function private.overdue_items(p_space uuid, p_user uuid, p_at timestamptz)
returns setof public.miss_items
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.miss_items i
   where i.space_id = p_space and i.owner_id = p_user and i.status <> 'void'
     and i.due_at <= p_at
     and coalesce(least(i.submitted_at, i.bailed_at, i.confirmed_at), 'infinity') > p_at
     and not (i.member_id = i.owner_id and exists (
           select 1 from public.pardon_requests r
            where r.space_id = i.space_id and r.member_id = i.member_id and r.day = i.day
              and r.created_at <= p_at and coalesce(r.decided_at, 'infinity') > p_at))
  union all
  select (jsonb_populate_record(null::public.miss_items, jsonb_build_object(
           'id', s.id, 'space_id', s.space_id, 'owner_id', s.user_id, 'member_id', s.user_id,
           'day', (s.grace_ends_at at time zone 'UTC')::date, 'kind', 'donation', 'due_at', s.grace_ends_at,
           'status', 'open', 'note', 'membership fee'))).*
    from public.subscriptions s
   where s.space_id = p_space and s.user_id = p_user
     and s.status in ('past_due', 'blocked') and s.grace_ends_at is not null and s.grace_ends_at <= p_at
$$;
