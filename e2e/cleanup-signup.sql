-- The workflow passes an exact, validated current-run manifest. Never sweep other runs.
\set ON_ERROR_STOP on
begin;
select :'tag' ~ '^r[0-9]{1,20}a[0-9]{1,7}$'
   and :'code' ~ ('^qa-signup-' || :'tag' || '-[a-f0-9]{12}$') as owned \gset
\if :owned
  delete from public.invites i using public.spaces s
   where i.space_id = s.id and s.slug = 'wmt' and i.code = :'code';
  delete from public.buddy_families b using public.spaces s
   where b.space_id = s.id and s.slug = 'wmt'
     and b.name in ('QA moved ' || :'tag', 'QA family ' || :'tag')
     and not exists (select 1 from public.buddy_family_members m where m.family_id = b.id);
  delete from migration.id_map
   where old_table = 'users' and old_id = 'e2e-moved-' || :'moved'
     and new_id = :'moved'::uuid
     and not exists (select 1 from public.profiles p where p.id = new_id);
\endif
commit;
