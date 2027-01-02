-- Undo FAMILY-NOTICE (20270222997630): the notice goes back to "You're in the <name> family" and private.family_title goes.
-- No row is touched. Run as one transaction.
begin;
do $$
declare
  v_old text := pg_get_functiondef('private.tell_family_ready()'::regprocedure);
  v_from constant text := '''You''''re in the '' || private.family_title(v_name)';
  v_to constant text := '''You''''re in the '' || v_name || '' family''';
begin
  if position(v_from in v_old) = 0 then raise exception 'FAMILY-NOTICE undo: tell_family_ready has changed (found 0 times); update this file'; end if;
  execute replace(v_old, v_from, v_to);
end $$;
drop function private.family_title(text);
commit;
