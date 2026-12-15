-- Removes the sign-up test member's invite (and anything left of a test sign-up older than a day).
\if :{?code}
  delete from public.invites where code = :'code';
\endif
delete from public.invites where code like 'qa-signup-%' and created_at < now() - interval '1 day';
-- D-11 and D-13: the test families (once their members are gone) and the moved member's id_map row (their account is removed by cleanup-signup.mjs).
delete from public.buddy_families b where (b.name like 'QA moved %' or b.name like 'QA family %')
   and not exists (select 1 from public.buddy_family_members m join public.profiles p on p.id = m.user_id where m.family_id = b.id);
delete from migration.id_map where old_table = 'users'
   and (old_id like 'e2e-moved-%' or old_id = md5('e2e-moved-' || new_id::text)::uuid::text)
   and not exists (select 1 from public.profiles p where p.id = new_id);
