-- Staging proofs: the test member named by first_name (included with \ir by the proof scripts).
-- Makes the temp table "target" (user_id, space_id, email) and stops unless exactly one active WMT
-- member has that first name (any case). Never prints an email address.
\if :{?first_name}
\else
  \echo 'Pass -v first_name=<their first name>'
  \quit
\endif
create temp table target on commit drop as
select m.user_id, m.space_id, u.email::text as email
  from public.memberships m
  join public.spaces sp on sp.id = m.space_id and sp.slug = 'wmt'
  join public.profiles p on p.id = m.user_id
  join auth.users u on u.id = m.user_id
 where m.status = 'active' and lower(btrim(p.first_name)) = lower(btrim(:'first_name'));

do $$
declare n integer := (select count(*) from target);
begin
  if n <> 1 then
    raise exception 'Expected one active WMT member with that first name; found %', n;
  end if;
end $$;
