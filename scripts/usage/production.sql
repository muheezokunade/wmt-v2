begin read only;
set local statement_timeout = '10s';
select json_build_object('bytes', pg_database_size(current_database()));
commit;
