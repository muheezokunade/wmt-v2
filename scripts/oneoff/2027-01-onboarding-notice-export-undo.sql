-- ONBOARDING-NOTICE-EXPORT undo (20270223021000), by itself. Staging first; on production only with Muheez.
-- Takes the onboarding notices back out of Download my data: export_my_data goes back to its body from before, byte for
-- byte. Run it BEFORE the ONBOARDING-NOTICE undo (2027-01-onboarding-notice-undo.sql), which drops the table this reads.
-- It stops, changing nothing, if the block isn't there exactly as the update left it. A second run stops at that check.
begin;
do $$
declare
  f regprocedure := 'public.export_my_data()'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_block text := $n$  -- ONBOARDING-NOTICE: the notices sent about them to the community assistant (kind, when, status).
  v_out := v_out || jsonb_build_object('onboarding_notices', (
    select coalesce(jsonb_agg(jsonb_build_object('kind', n.kind, 'made_at', n.made_at, 'status', n.status, 'sent_at', n.sent_at)
                              order by n.made_at), '[]'::jsonb)
      from private.onboarding_notices n where n.user_id = v_user));
$n$;
begin
  if position(v_block in v_old) = 0 then
    raise exception 'ONBOARDING-NOTICE-EXPORT undo: the block is not in export_my_data, so there is nothing to undo';
  end if;
  execute replace(v_old, v_block, '');
end $$;
select 'ONBOARDING-NOTICE-EXPORT undo: done';
commit;
