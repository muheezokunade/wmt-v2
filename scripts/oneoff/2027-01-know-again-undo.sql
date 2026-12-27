-- Undo KNOW-AGAIN (20270223007000). Run as one transaction. It takes out the two functions, Download my data's
-- 'surah_returns' section, and the table. The table holds only this feature's rows (which questions come back when, for
-- each member); they go with it, so run this only with the owner's yes.
begin;
drop function if exists public.record_surah_answers(uuid, integer, jsonb);
drop function if exists public.my_surah_returns(uuid);
do $$
declare
  v_old text := pg_get_functiondef('public.export_my_data()'::regprocedure);
  v_start int := position('  -- KNOW-AGAIN: the questions that come back (Know a surah).' in v_old);
  v_end int := position($m$  v_out := v_out || jsonb_build_object('missed_day_undos', ($m$ in v_old);
begin
  if v_start = 0 or v_end <= v_start then raise exception 'KNOW-AGAIN undo: export_my_data has changed; update this file'; end if;
  execute substr(v_old, 1, v_start - 1) || substr(v_old, v_end);
end $$;
drop table if exists private.surah_returns;
commit;
