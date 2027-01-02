-- Read-only, counts only: how many members have a reading place ahead of the pages counted in their khatm.
-- Names nobody, here or in the output, and prints no one's place or pages.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Changes nothing.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\echo 'Members with a saved reading place, by how far it is ahead of the page their khatm has reached'
with readers as (
  select 1 + mod(coalesce(p.start_page, 1) - 1 + coalesce((select sum(d.pages) from public.quran_reading_days d
           where d.space_id = p.space_id and d.user_id = p.user_id), 0), 604) as counted, p.reader_page as place
    from public.quran_profiles p
    join public.spaces s on s.id = p.space_id and s.slug = 'wmt'
    join public.memberships m on m.space_id = p.space_id and m.user_id = p.user_id and m.status = 'active'
   where p.reader_page is not null
)
select count(*) as with_a_place,
       count(*) filter (where place - counted between 1 and 20) as ahead_1_to_20,
       count(*) filter (where place - counted > 20) as further_ahead,
       count(*) filter (where place = counted) as same_page,
       count(*) filter (where place < counted) as behind
  from readers;
rollback;
