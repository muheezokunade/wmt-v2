-- Undo ADMIN-FAST (supabase/migrations/20270223026000_admin_fast.sql): admin_members, no_buddy and admin_waiting go back to
-- the one-member functions, each changed back in place (text checked to appear exactly once; run a second time it stops
-- with "has changed (found 0 times)" and changes nothing); then the three helpers and the index go. Afterwards the three
-- functions are byte for byte as before. Run as postgres:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f scripts/oneoff/2027-01-admin-fast-undo.sql

create function pg_temp.af_unpatch(p_fn regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
begin
  if v_n <> 1 then
    raise exception 'ADMIN-FAST undo: % has changed (found % times): %', p_fn, v_n, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

select pg_temp.af_unpatch('private.admin_waiting(uuid, uuid)',
$n$                        or exists (select 1 from private.current_families(p_space) cf where cf.family_id is not null)  -- ADMIN-FAST
                      then (select count(*) from public.memberships m join private.current_families(p_space) cf on cf.user_id = m.user_id
                             where m.space_id = p_space and m.status = 'active'
                              and m.role not in ('owner', 'admin') and cf.family_id is null
$n$,
$o$                        or exists (select 1 from public.memberships m where m.space_id = p_space and m.status = 'active'
                                     and private.current_family(m.user_id, p_space) is not null)
                      then (select count(*) from public.memberships m where m.space_id = p_space and m.status = 'active'
                              and m.role not in ('owner', 'admin') and private.current_family(m.user_id, p_space) is null
$o$);
select pg_temp.af_unpatch('private.no_buddy(uuid)',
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
$n$,
$o$    select m.user_id, private.current_family(m.user_id, p_space) as family_id, p.gender,
           private.on_full_pause(p_space, m.user_id) as paused
      from public.memberships m
      join public.profiles p on p.id = m.user_id
     where m.space_id = p_space and m.status = 'active'
       and (private.current_family(m.user_id, p_space) is not null or m.solo_since is not null) -- SOLO
       and private.current_buddy(p_space, m.user_id) is null
$o$);
select pg_temp.af_unpatch('public.admin_members(uuid, boolean)',
$n$    select jsonb_agg(row_to_json(x)::jsonb - 'sort_key' order by x.sort_key, x.first_name nulls last, x.user_id)
$n$,
$o$    select jsonb_agg(row_to_json(x)::jsonb - 'sort_key' order by x.sort_key, x.first_name nulls last)
$o$);
select pg_temp.af_unpatch('public.admin_members(uuid, boolean)',
$n$          -- ADMIN-FAST: each member's date, family and buddy for the whole space at once.
          join private.member_days(p_space) d on d.user_id = m.user_id
          left join private.current_families(p_space) cf on cf.user_id = m.user_id
          left join public.buddy_families f on f.id = cf.family_id
          left join private.current_buddies(p_space) cb on cb.user_id = m.user_id
          left join public.profiles b on b.id = cb.buddy_id
$n$,
$o$          cross join lateral (select private.member_date(p_space, m.user_id) as today offset 0) d
          left join public.buddy_families f on f.id = private.current_family(m.user_id, p_space)
          left join public.profiles b on b.id = private.current_buddy(p_space, m.user_id)
$o$);

drop function pg_temp.af_unpatch(regprocedure, text, text);
drop function private.current_buddies(uuid);
drop function private.current_families(uuid);
drop function private.member_days(uuid);
drop index if exists public.task_days_owner_ticked;
