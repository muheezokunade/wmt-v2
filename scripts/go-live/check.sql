-- Go live, step "check" (read-only): the WMT Space, its settings and owner on production.
-- Counts and settings only; no member's name or email.
\set ON_ERROR_STOP on
select (select count(*) from public.spaces where slug = 'wmt') as wmt_space,
       (select count(*) from public.space_settings s join public.spaces sp on sp.id = s.space_id where sp.slug = 'wmt') as wmt_settings,
       (select count(*) from public.memberships m join public.spaces sp on sp.id = m.space_id
         where sp.slug = 'wmt' and m.role = 'owner' and m.status = 'active') as owners,
       (select count(*) from public.memberships m join public.spaces sp on sp.id = m.space_id
         where sp.slug = 'wmt' and m.status = 'active') as active_members;
