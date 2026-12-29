-- Saturday 2 January, to midnight Lagos: Friday's notes fall due at 9am, and a member who owes them can't tick until done.
begin;
select pg_temp.run('2027-01-01 23:00+00', '2027-01-02 23:00+00');
commit;
