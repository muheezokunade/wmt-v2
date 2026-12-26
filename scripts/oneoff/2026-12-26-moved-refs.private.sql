-- Read-only (Muheez, 26 Dec): which old accounts have already moved, and which emails already have an account here, as hashes
-- only, to compare with scripts/old-app/accounts-26dec.sql. The output is encrypted (go-live, step oneoff). Delete after use.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\pset format unaligned
\pset fieldsep '|'
\echo 'Moved'
select 'moved', md5(i.old_id), m.status
  from migration.id_map i
  left join public.memberships m on m.user_id = i.new_id and m.space_id = (select id from public.spaces where slug = 'wmt')
 where i.old_table = 'users' order by 2;
\echo 'Has an account here'
select 'here', md5(lower(btrim(u.email))), m.status
  from auth.users u
  left join public.memberships m on m.user_id = u.id and m.space_id = (select id from public.spaces where slug = 'wmt')
 where u.email is not null order by 2;
rollback;
