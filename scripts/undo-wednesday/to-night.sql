-- 2pm to midnight Lagos on 1 January: Kuala Lumpur's 1 January closes at 4pm Lagos, Lagos's at 11pm.
begin;
select pg_temp.run('2027-01-01 13:00+00', '2027-01-01 23:00+00');
commit;
