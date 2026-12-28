-- Undo NO-FEE-DOWNLOAD (20270223013000) by itself: psql -v ON_ERROR_STOP=1 -1 -f, then remove its row from
-- supabase_migrations.schema_migrations. Takes out only the piece it put in, found exactly once.
do $$
declare
  def text := pg_get_functiondef('public.export_my_data()'::regprocedure);
  piece constant text := E'  v_out := v_out || jsonb_build_object(''no_fee'', (   -- NO-FEE-DOWNLOAD\n'
    || E'    select coalesce(jsonb_agg(jsonb_build_object(''space_id'', f.space_id, ''since'', f.since, ''reason'', f.reason) order by f.since), ''[]''::jsonb)\n'
    || E'      from private.fee_free f where f.user_id = v_user));\n';
  v_n integer := (length(def) - length(replace(def, piece, ''))) / length(piece);
begin
  if v_n <> 1 then raise exception 'NO-FEE-DOWNLOAD undo: export_my_data is not as it left it (found % times)', v_n; end if;
  execute replace(def, piece, '');
end $$;
