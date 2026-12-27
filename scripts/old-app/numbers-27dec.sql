-- Read-only, on the old app (Muheez, 27 Dec): WhatsApp numbers for some members, for the owner. Its whole output is
-- encrypted (old-app-lookup.yml). It names nobody: each is found by part of a hash of a random id. Delete after use.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\pset format unaligned
\pset fieldsep '|'
select left(md5(u.id::text), 8) as ref, u.username,
       (select string_agg(distinct p.phone_number, ' / ') from public.user_profiles p where p.user_id = u.id) as profile,
       (select string_agg(distinct o.whatsapp_number, ' / ') from public.member_onboarding_profiles o where o.user_id = u.id) as whatsapp,
       (select string_agg(distinct o.phone_number, ' / ') from public.member_onboarding_profiles o where o.user_id = u.id) as phone
  from public.users u
 where left(md5(u.id::text), 8) in (
  '02ea2ae7', '04e462fa', '0a65aa87', '16b2d6bc', '1cd06a5d', '2063a6a7', '25b86949', '2ab1b536',
  '2c1684c2', '2deda3d0', '30705af3', '30bf5a30', '368688a0', '3bc98c2c', '4024dd80', '41333d02',
  '49b91989', '53ff473a', '559860ce', '59460223', '5b8a1987', '5ff7ad5b', '616777b9', '642a9cd3',
  '6752b07a', '6c049161', '7c9ff9fe', '81f9ed12', 'a001cd68', 'a7eaa08f', 'a9a774cd', 'ad0cbe5c',
  'b716a682', 'bc79437e', 'be5ce4b6', 'c76ddb9d', 'c8f6ade2', 'e3f4feba', 'e40ac0d7', 'e605af63',
  'e780e7dc', 'e7d2be77', 'edbcd306', 'f18452c3', 'f3e015cb', 'fa89e898', 'ffae661e')
 order by u.username;
rollback;
