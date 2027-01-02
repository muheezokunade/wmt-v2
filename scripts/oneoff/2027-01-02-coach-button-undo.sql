-- COACH-BUTTON-OFF undo (20270222997600), by itself. Staging first; on production only with Muheez.
-- It takes away one column, profiles.coach_button_hidden, and with it who had turned the coach's button off: nothing else is
-- kept there. Chats, agreements and every other setting stay. The app already copes: without the column the button shows for
-- everyone the coach is offered to, and Settings has no switch for it.
-- To put it back: take the line 20270222997600 out of supabase_migrations.schema_migrations, then apply the update again.
-- Everyone starts with the button on. Prints a count only. A second run stops and changes nothing.
begin;
set local lock_timeout = '4s';
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'coach_button_hidden') then
    raise exception 'COACH-BUTTON-OFF undo: the column isn''t there; nothing was changed';
  end if;
end $$;
select count(*) as had_turned_it_off from public.profiles where coach_button_hidden;
alter table public.profiles drop column coach_button_hidden;
commit;
notify pgrst, 'reload schema';
