-- How many of the members in the families named have moved already, and how many there are: "10|10". Counts only.
-- Go live's move step runs it after the old app's export is loaded and before anything else, for check-moved.sh.
--   psql "$DB_URL" -X -qAt -v families='Azm' -f moved-already.sql
\set ON_ERROR_STOP on
set client_min_messages = warning;
\set moved_before ''
\set running_on ''
\ir scope.sql
select (select count(*) from scope_old s
         where exists (select 1 from migration.id_map m where m.old_table = 'users' and m.old_id = s.id::text)),
       (select count(*) from scope_old);
