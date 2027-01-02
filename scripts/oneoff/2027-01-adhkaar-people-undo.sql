-- Undo ADHKAAR-PEOPLE (20270222997637): only the owner is shown the adhkaar again, and the names are removed. The app carries on:
-- without the function, the tab shows for the owner only.
begin;
set local lock_timeout = '5s';
drop function public.my_adhkaar(uuid);
drop table private.adhkaar_people;
do $$ begin
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    delete from supabase_migrations.schema_migrations where version = '20270222997637';
  end if;
end $$;
commit;
