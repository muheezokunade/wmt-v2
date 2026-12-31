-- After the undo, on the app as it was: the hours go on to the night of 4 January. 11 asks for a pause on the 3rd, 20 pays
-- late on the 3rd, and everyone ticks every day.
begin;
select pg_temp.run(:'resume'::timestamptz, '2027-01-04 23:00+00');
commit;
