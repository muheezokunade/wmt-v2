-- FAMILY-NOTICE (Reviewer, #830 29 Dec 18:10, item 7): "You're in the Test family family". The notice when an admin places
-- someone now names the family as the app does (src/lib/families.ts, familyTitle): "Ihsan family", "Test family" as it is,
-- and the old app's "Family Falah" as "Falah family". private.family_title is that rule; tell_family_ready is changed in
-- place, its one line checked to be there once. Undo: scripts/oneoff/2027-01-family-notice-undo.sql.
create function private.family_title(p_name text)
returns text language sql immutable set search_path = '' as $$
  select case when x ~* '\yfamily$|^family\s' then x else x || ' family' end
    from (select regexp_replace(btrim(p_name), '^family\s+(?!of\y)(?=[^\s\d]{2})', '', 'i') as x) n
$$;
revoke all on function private.family_title(text) from public, anon, authenticated;

do $$
declare
  v_old text := pg_get_functiondef('private.tell_family_ready()'::regprocedure);
  v_from constant text := '''You''''re in the '' || v_name || '' family''';
  v_to constant text := '''You''''re in the '' || private.family_title(v_name)';
begin
  if (length(v_old) - length(replace(v_old, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'FAMILY-NOTICE: tell_family_ready has changed (found % times); update this migration',
      (length(v_old) - length(replace(v_old, v_from, ''))) / length(v_from);
  end if;
  execute replace(v_old, v_from, v_to);
end $$;
