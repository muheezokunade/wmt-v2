-- Undo MEMORISE-PLACES (20270223017000) by itself: the function, the switch, the surah reference and the two columns.
-- Refuses while any portion still has a place, so nobody's places go without a decision. To drop them anyway (after
-- Muheez agreed), run 2027-01-memorise-places-undo-drop-places.sql (the runner takes no -v). The refusal gives the count.
\if :{?drop_places}
\else
  \set drop_places 0
\endif
begin;
select set_config('wmt.drop_places', :'drop_places', true);
do $$
declare n integer;
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'quran_hifdh_logs' and column_name = 'first_ayah') then
    return;   -- already undone: the rest is if-exists too
  end if;
  execute 'select count(*) from public.quran_hifdh_logs where first_ayah is not null' into n;
  if n > 0 and current_setting('wmt.drop_places') <> '1' then
    raise exception 'memorise_places_undo: % portions have a place (select count(*) from public.quran_hifdh_logs where first_ayah is not null); run 2027-01-memorise-places-undo-drop-places.sql to drop them', n;
  end if;
end $$;
drop function if exists public.set_quran_hifdh_place(uuid, uuid, text, text);
delete from private.rule_dates where rule = 'memorise_places';
drop function if exists private.hifdh_ayah_n(text);
drop table if exists private.hifdh_surahs;
alter table public.quran_hifdh_logs
  drop constraint if exists quran_hifdh_place_both,
  drop column if exists first_ayah,
  drop column if exists last_ayah;
commit;
