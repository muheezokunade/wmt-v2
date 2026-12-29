-- SALAH-ALERT-PAUSED (Reviewer, #830 29 Dec 21:35, 1): someone whose ticking is paused still gets every salah alert, but it
-- says only "It's time to pray." They can't tick, so it doesn't ask them to.
--
--   * Decided when the alert is sent, not when the day's five are queued: whoever pays at noon is asked to tick from Asr on,
--     and whoever is paused from tonight isn't asked tomorrow. The rule is the one that refuses the tick itself
--     (private.overdue_items, as in public.set_task_done).
--   * The time, the title and who gets it are the same.
--   * Changes public.claim_notification_batch(integer, boolean) only, as 20270222997800 left it.
--   * Undo: docs/runbooks/undo-salah-alert-paused.sql (not needed before undo-salah-alerts.sql, which replaces the function).
do $$
declare
  f constant regprocedure := 'public.claim_notification_batch(integer, boolean)'::regprocedure;
  v_new text := pg_get_functiondef(f);
  v_edits constant text[] := array[
$o$        delete from public.notifications x where x.id = n.id;
        continue;
      end if;
    end if;
$o$,
$n$        delete from public.notifications x where x.id = n.id;
        continue;
      end if;
      if exists (select 1 from private.overdue_items(n.space_id, n.user_id, v_now)) then   -- SALAH-ALERT-PAUSED
        n.body := 'It’s time to pray.';
      end if;
    end if;
$n$,
$o$       set push_status = 'sending', push_claimed_at = v_now, push_attempts = x.push_attempts + 1
$o$,
$n$       set push_status = 'sending', push_claimed_at = v_now, push_attempts = x.push_attempts + 1, body = n.body   -- SALAH-ALERT-PAUSED
$n$];
begin
  for i in 1 .. array_length(v_edits, 1) / 2 loop
    if (length(v_new) - length(replace(v_new, v_edits[2 * i - 1], ''))) / length(v_edits[2 * i - 1]) <> 1 then
      raise exception 'SALAH-ALERT-PAUSED: claim_notification_batch has changed (edit %); look at it again', i;
    end if;
    v_new := replace(v_new, v_edits[2 * i - 1], v_edits[2 * i]);
  end loop;
  execute v_new;
end $$;
