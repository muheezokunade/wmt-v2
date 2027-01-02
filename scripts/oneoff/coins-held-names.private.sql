-- Read only, its output encrypted to the Reviewer (.private.sql), from Saturday 2 January. Who holds 80 coins or more, for the owner,
-- and what the coin shop holds now.
begin transaction read only;
set local statement_timeout = '30s';
select c.coins, p.first_name, split_part(u.email, '@', 1) as email_name, m.role, coalesce(f.name, '(no family)') as family
  from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
  join public.member_stats c on c.space_id = m.space_id and c.user_id = m.user_id
  join public.profiles p on p.id = m.user_id join auth.users u on u.id = m.user_id
  left join public.buddy_family_members a on a.space_id = m.space_id and a.user_id = m.user_id and a.left_on is null
  left join public.buddy_families f on f.id = a.family_id
 where m.status = 'active' and c.coins >= 80 order by c.coins desc, p.first_name;
select private.coin_shop_open(s.id) as shop_open, (select count(*) from public.shop_rewards r where r.space_id = s.id) as gifts,
       (select count(*) from public.shop_rewards r where r.space_id = s.id and r.shown) as shown,
       (select count(*) from public.shop_redemptions r where r.space_id = s.id) as requests from public.spaces s where s.slug = 'wmt';
commit;
