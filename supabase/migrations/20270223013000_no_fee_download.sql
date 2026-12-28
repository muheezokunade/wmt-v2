-- NO-FEE-DOWNLOAD (Reviewer, #830 28 Dec 14:05, from WHO-CAN-CALL): "Download my data" also holds their own no-fee record
-- (private.fee_free, from NO-FEE 20270222930000): that they pay no fee, in which group, since when, and the owner's reason.
-- Who set it isn't theirs, so it isn't given. The owner's screen says the reason is shown to the member in their download
-- (a sentence Muheez is asked to approve; not in this update). For after 11 January. The piece it adds must be found exactly
-- once. Undo: scripts/oneoff/2027-01-no-fee-download-undo.sql.
do $$
declare
  def text := pg_get_functiondef('public.export_my_data()'::regprocedure);
  old constant text := E'  return v_out;\nend;';
  v_n integer := (length(def) - length(replace(def, old, ''))) / length(old);
begin
  if v_n <> 1 then raise exception 'NO-FEE-DOWNLOAD: export_my_data has changed (found % times); update this migration', v_n; end if;
  execute replace(def, old, E'  v_out := v_out || jsonb_build_object(''no_fee'', (   -- NO-FEE-DOWNLOAD\n'
    || E'    select coalesce(jsonb_agg(jsonb_build_object(''space_id'', f.space_id, ''since'', f.since, ''reason'', f.reason) order by f.since), ''[]''::jsonb)\n'
    || E'      from private.fee_free f where f.user_id = v_user));\n' || old);
end $$;
