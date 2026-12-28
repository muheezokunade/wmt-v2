-- Undo CALM-PAUSED (20270222998500), by itself: queue_due_notifications as before, the helpers and the flag gone.
-- Run with psql -v ON_ERROR_STOP=1 -1 -f. Afterwards remove the migration's row from supabase_migrations.schema_migrations.
create function pg_temp.calm_patch(p_fn regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
begin
  if v_n <> 1 then
    raise exception 'CALM-PAUSED undo: % is not as 998500 left it (found % times): %', p_fn, v_n, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;
-- Only 998500's three pieces go back; anything else in the function stays as it is.
select pg_temp.calm_patch('private.queue_due_notifications()',
E'          elsif v_local::time >= time \'20:00\' and v_local::time < time \'21:00\' then\n            -- CALM-PAUSED (998500, off until the calm_paused flag is on): 8pm only when they can still clear it that evening,\n            -- and only on the first five blocked days; with words that say what to do before 11pm.\n            if not public.feature_enabled(\'calm_paused\', m.space_id) then\n              perform private.queue_notification(m.space_id, m.user_id, \'nudge\', \'Ticking is still paused\', left(v_paused, 200),\n                v_paused_url, \'nudge:\' || v_day);\n              v_queued := v_queued + 1;\n            elsif private.paused_evening_line(m.space_id, m.user_id, v_now) is not null\n                  and private.blocked_days_before(m.space_id, m.user_id, v_day) < 5 then\n              perform private.queue_notification(m.space_id, m.user_id, \'nudge\', \'There’s still time today\',\n                left(private.paused_evening_line(m.space_id, m.user_id, v_now), 200), v_paused_url, \'nudge:\' || v_day);\n              v_queued := v_queued + 1;\n            end if;\n          end if;',
E'          elsif v_local::time >= time \'20:00\' and v_local::time < time \'21:00\' then\n            perform private.queue_notification(m.space_id, m.user_id, \'nudge\', \'Ticking is still paused\', left(v_paused, 200),\n              v_paused_url, \'nudge:\' || v_day);\n            v_queued := v_queued + 1;\n          end if;');
select pg_temp.calm_patch('private.queue_due_notifications()',
E'        if v_item.due_at - v_now <= make_interval(hours => v_before)\n           -- CALM-PAUSED: one reminder for a voice note (an hour before), not two with the same words.\n           and not (v_before = 2 and v_item.kind <> \'donation\' and public.feature_enabled(\'calm_paused\', m.space_id)) then',
E'        if v_item.due_at - v_now <= make_interval(hours => v_before) then');
select pg_temp.calm_patch('private.paused_line(uuid, uuid, timestamp with time zone)',
E'            -- CALM-PAUSED: notes are sent on WhatsApp, not recorded in the app (Reviewer, #830 28 Dec 07:57).\n            else format(\'Your voice note for %s is overdue. %s it to tick again.\', v_day,\n                        case when public.feature_enabled(\'calm_paused\', p_space) then \'Send\' else \'Record\' end) end',
E'            else format(\'Your voice note for %s is overdue. Record it to tick again.\', v_day) end');
drop function pg_temp.calm_patch(regprocedure, text, text);
drop function private.paused_evening_line(uuid, uuid, timestamptz);
drop function private.blocked_days_before(uuid, uuid, date);
delete from public.feature_flags where key = 'calm_paused';
delete from public.platform_flags where key = 'calm_paused';
-- The flag's name off the two lists, as private.allow_feature_flag put it on.
do $$
declare v_list text;
begin
  select string_agg(quote_literal(m[1]), ', ' order by m[1]) into v_list
    from pg_catalog.pg_constraint c, regexp_matches(pg_catalog.pg_get_constraintdef(c.oid), '''([a-z0-9_]+)''', 'g') m
   where c.conname = 'platform_flags_key_check' and c.conrelid = 'public.platform_flags'::regclass and m[1] <> 'calm_paused';
  execute 'alter table public.platform_flags drop constraint platform_flags_key_check, add constraint platform_flags_key_check check (key in (' || v_list || '))';
  execute 'alter table public.feature_flags drop constraint feature_flags_key_check, add constraint feature_flags_key_check check (key in (' || v_list || '))';
end $$;
