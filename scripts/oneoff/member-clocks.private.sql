-- Read only, its output encrypted to the Reviewer (.private.sql), from Saturday 2 January. Which clock each active member's day runs on.
begin transaction read only;
set local statement_timeout = '30s';
select private.member_time_zone(m.space_id, m.user_id) as clock, to_char(now() at time zone private.member_time_zone(m.space_id, m.user_id), 'Dy HH24:MI') as time_there, count(*) as members
  from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
 where m.status = 'active' group by 1, 2 order by 3 desc, 1;
select private.member_time_zone(m.space_id, m.user_id) as clock, p.first_name, split_part(u.email, '@', 1) as email_name
  from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
  join public.profiles p on p.id = m.user_id join auth.users u on u.id = m.user_id
 where m.status = 'active' and private.member_time_zone(m.space_id, m.user_id) is distinct from 'Africa/Lagos' order by 1, 2;
commit;
