-- PAUSE-FEE undo (20270222996000), by itself. Staging first; on production only with Muheez.
-- From here on, a new pause of all actions moves the fee date later by its days again, as before, whatever the start date in
-- private.pause_fee_rule_from says (nothing else reads it). The free days wait for a pause either way.
--   * Nobody's date changes when this runs. A pause made while the rule was on doesn't get its days afterwards, and cancelling
--     or ending it moves nothing: each pause still gives back only what it added itself. (The function from before 996000 would
--     have taken days back that such a pause never gave, so it isn't put back as it was.)
--   * It takes one line out of private.pause_moves_fee. The note in reactivate_member and the words in trial_payments stay:
--     they do no harm. If the function isn't what we expect, it stops and changes nothing.
--   * The app's words go by their own copy of the date (PAUSE_FEE_RULE_FROM in src/lib/pauseRequests.ts): set it to a day far
--     ahead, like 2099-01-01, in the same release, and they say again that a pause moves the fee.
-- TO PUT THE RULE BACK: take the line 20270222996000 out of supabase_migrations.schema_migrations, then apply the update again.
-- That brings back the start date written in that file: if a later migration had set another, set it again.
-- Prints nothing about anyone. A second run stops at the check.
begin;
set local lock_timeout = '4s';
do $$
declare
  def text := pg_get_functiondef('private.pause_moves_fee()'::regprocedure);
  c_rule constant text := $r$  if tg_op = 'INSERT' and not (v_ending or v_away or v_moves) then return null; end if;
$r$;
begin
  if (length(def) - length(replace(def, c_rule, ''))) / length(c_rule) <> 1 then
    raise exception 'PAUSE-FEE undo: private.pause_moves_fee is not what we expect; nothing was changed';
  end if;
  execute replace(def, c_rule, '');
end $$;
commit;
