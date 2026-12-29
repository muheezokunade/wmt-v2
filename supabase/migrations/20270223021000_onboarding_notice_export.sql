-- ONBOARDING-NOTICE, part 2 (Reviewer, #830 29 Dec 12:00): Download my data carries the member's own onboarding notices
-- (kind, when, status), as their other records. Its own small update, to go in once the waiting updates that patch
-- export_my_data are live, and before real members' notices are switched on.
-- Patched in place, as 20270223013000 does: the block goes just before the function's final return, so other updates'
-- lines and their undos are left alone. It stops, changing nothing, if that return isn't there exactly once.
-- Undo: scripts/oneoff/2027-01-onboarding-notice-export-undo.sql.
do $$
declare
  f regprocedure := 'public.export_my_data()'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_mark text := E'  return v_out;\nend;';
  v_new text;
begin
  if to_regclass('private.onboarding_notices') is null then
    raise exception 'ONBOARDING-NOTICE-EXPORT: 20270223020000 is not here';
  end if;
  if (length(v_old) - length(replace(v_old, v_mark, ''))) / length(v_mark) <> 1 then
    raise exception 'ONBOARDING-NOTICE-EXPORT: public.export_my_data has changed; update this migration';
  end if;
  v_new := replace(v_old, v_mark, $n$  -- ONBOARDING-NOTICE: the notices sent about them to the community assistant (kind, when, status).
  v_out := v_out || jsonb_build_object('onboarding_notices', (
    select coalesce(jsonb_agg(jsonb_build_object('kind', n.kind, 'made_at', n.made_at, 'status', n.status, 'sent_at', n.sent_at)
                              order by n.made_at), '[]'::jsonb)
      from private.onboarding_notices n where n.user_id = v_user));
$n$ || v_mark);
  execute v_new;
end $$;
