-- UNFINISHED-SIGN-UPS (Reviewer, #830 26 Dec 09:10): Admin -> Who signed up shows who stopped halfway, and where, so the
-- owner can follow up. Each row gets a stage (null when there's nothing to follow up):
--   saved      the Join form was sent (a place saved), and that email has never signed in;
--   signed_in  signed in, never joined: an account with no membership anywhere. They never sent the Join form, so they
--              weren't in this list before: they come in WMT's own list as rows of their own, with an email and no number;
--   welcome    joined, Welcome not finished.
-- An hour's grace before anyone counts. Never anyone deactivated, moved from the old app (migration.id_map), or who asked
-- for their account to be deleted. The email and number stay the owner's (OWNER-ONLY); an admin sees the name, the stage
-- and when, and no part of an email: with no first name saved, the name is "No name yet". `placed` says whether they saved
-- a place (sent the Join form), so the owner's message can send each to their next step. Only the function changes.
-- Number: right after tonight's two (Reviewer, #830 11:12), as it depends on nothing of Monday's.

create or replace function public.admin_season_signups(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_owner boolean;
  v_since timestamptz := private.rules_now() - interval '1 hour';
  v_wmt boolean := exists (select 1 from public.spaces s where s.id = p_space and s.slug = 'wmt');
begin
  perform private.require_admin(p_space);
  v_owner := private.is_owner(p_space);
  return coalesce((
    with accounts as (
      select u.id, lower(u.email) as email, u.created_at, u.last_sign_in_at
        from auth.users u
       where u.email is not null and u.deleted_at is null and not coalesce(u.is_anonymous, false)
    ),
    -- Where each account stands in this group.
    here as (
      select a.id, a.email, a.created_at, a.last_sign_in_at, m.status, m.created_at as joined_at,
             o.completed_at, coalesce(o.from_old_app, false) as from_old_app,
             exists (select 1 from migration.id_map x where x.old_table = 'users' and x.new_id = a.id) as moved,
             exists (select 1 from public.memberships n where n.user_id = a.id) as anywhere,
             exists (select 1 from public.profiles p where p.id = a.id and p.deletion_requested_at is not null) as gone
        from accounts a
        left join public.memberships m on m.space_id = p_space and m.user_id = a.id
        left join public.onboarding o on o.space_id = p_space and o.user_id = a.id
    ),
    form as (
      select r.*, h.id as user_id, h.status, h.joined_at, h.completed_at, h.from_old_app, h.moved, h.anywhere, h.last_sign_in_at,
             h.created_at as account_at, h.gone
        from public.website_registrations r
        left join lateral (select * from here where here.email = r.email order by here.created_at limit 1) h on true
       where r.space_id = p_space
    ),
    rows as (
      -- The Join form, as before.
      select f.id::text as id, f.season, f.first_name, f.email, f.whatsapp, f.focus, f.created_at, f.friend_code,
             coalesce(f.status = 'active', false) as joined,
             case when f.moved or f.from_old_app or f.status = 'deactivated' or f.gone then null
                  when f.status = 'active' then case when f.completed_at is null and f.joined_at <= v_since then 'welcome' end
                  when f.status is not null then null
                  when f.last_sign_in_at is not null then case when coalesce(f.anywhere, false) then null when f.account_at <= v_since then 'signed_in' end
                  when f.created_at <= v_since then 'saved'
             end as stage, true as placed
        from form f
      union all
      -- Signed in, never joined anything, with no Join form: WMT's list only (only WMT takes sign-ups, G-14).
      select h.id::text, null, coalesce(nullif(btrim(p.first_name), ''), 'No name yet'), h.email, null, '{}'::text[],
             h.created_at, null, false, 'signed_in', false
        from here h left join public.profiles p on p.id = h.id
       where v_wmt and h.last_sign_in_at is not null and not h.anywhere and not h.moved and not h.gone and h.created_at <= v_since
         and not exists (select 1 from public.website_registrations r where r.space_id = p_space and r.email = h.email)
      union all
      -- Joined (an invite, say) with no Join form, Welcome not finished.
      select h.id::text, null, coalesce(nullif(btrim(p.first_name), ''), 'No name yet'), h.email, null, coalesce(o.focus, '{}'::text[]),
             h.joined_at, null, true, 'welcome', false
        from here h left join public.profiles p on p.id = h.id left join public.onboarding o on o.space_id = p_space and o.user_id = h.id
       where h.status = 'active' and h.completed_at is null and not h.from_old_app and not h.moved and not h.gone and h.joined_at <= v_since
         and exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = h.id and m.role = 'member')
         and not exists (select 1 from public.website_registrations r where r.space_id = p_space and r.email = h.email)
    )
    select jsonb_agg(jsonb_build_object(
             'id', x.id, 'season', x.season, 'first_name', x.first_name,
             'email', case when v_owner then x.email end, 'whatsapp', case when v_owner then x.whatsapp end, /* OWNER-ONLY */
             'focus', to_jsonb(x.focus), 'created_at', x.created_at,
             'invited_by', (select coalesce(nullif(btrim(p.first_name), ''), 'Member')
                              from public.friend_codes c join public.profiles p on p.id = c.user_id
                             where c.space_id = p_space and c.code = x.friend_code),
             'joined', x.joined, 'stage', x.stage, 'placed', x.placed)
           order by x.created_at desc, x.email)
      from rows x), '[]'::jsonb);
end;
$$;
