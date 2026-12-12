-- G-17 (Builder (Claude 3), #27, 12 Dec): a STAGING test member's prayer city, so the Today arc can
-- be checked for Abuja and London (tracker: "Arc shows correct Fajr to Isha times for Lagos, Abuja
-- and London test members"). Sets profiles.prayer_city/country as Settings > Prayer times does and
-- keeps their method. Their time zone is left alone: the arc shows the city's times on the member's
-- own clock. Audited.   psql -v first_name=<who> -v city=Abuja|London|Lagos -f ...
\set ON_ERROR_STOP on
\if :{?city}
\else
  \echo 'Pass -v city=Abuja, London or Lagos'
  \quit
\endif
select coalesce(case :'city' when 'Abuja' then 'Nigeria' when 'Lagos' then 'Nigeria' when 'London' then 'United Kingdom' end, '') as country \gset
select :'country' <> '' as city_ok \gset
\if :city_ok
\else
  do $$ begin raise exception 'city must be Abuja, London or Lagos.'; end $$;
\endif
begin;
\ir pick-member.sql
update public.profiles p set prayer_city = :'city', prayer_country = :'country' from target t where p.id = t.user_id;
insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
select space_id, null, 'staging_proofs.g17_city', 'profiles', user_id,
       jsonb_build_object('by', 'staging-proofs', 'staging_only', true, 'city', :'city')
  from target;
select p.first_name, p.prayer_city, p.prayer_country, p.prayer_method, p.time_zone as their_clock
  from target t join public.profiles p on p.id = t.user_id;
commit;
