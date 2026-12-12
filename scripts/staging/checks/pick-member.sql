-- Match the name across the Space before checking the address, so ambiguous names fail closed.
create temp table check_member on commit drop as
select m.user_id, m.space_id, u.email
from public.memberships m
join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
join public.profiles p on p.id = m.user_id
join auth.users u on u.id = m.user_id
where m.status = 'active' and lower(btrim(p.first_name)) = lower(btrim(:'first_name'));

do $$
begin
  if (select count(*) from check_member) <> 1
     or not exists (select 1 from check_member
       where lower(email) ~ '^(qa-proof\+[0-9]+|wmt-staging-[a-z0-9-]+)@example\.test$')
  then raise exception 'Use a unique first name belonging to an active synthetic WMT member.'; end if;
end $$;
