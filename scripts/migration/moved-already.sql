-- How many of the members in the families named have moved already, and how many there are: "10|10". Counts only.
-- With moved_before given, those who moved before that date aren't in this run (scope.sql), so they aren't counted: one
-- person who came over early doesn't hold up the rest of their family.
-- Go live's move step runs it after the old app's export is loaded and before anything else, for check-moved.sh.
--   psql "$DB_URL" -X -qAt -v families='Azm' -v moved_before= -f moved-already.sql
\set ON_ERROR_STOP on
set client_min_messages = warning;
\set running_on ''
\ir scope.sql
select (select count(*) from scope_old s
         where exists (select 1 from migration.id_map m where m.old_table = 'users' and m.old_id = s.id::text)),
       (select count(*) from scope_old);
