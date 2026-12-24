-- private.paused_line(p_space uuid, p_user uuid, p_at timestamp with time zone, OUT line text, OUT url text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222450000_true_reminders.sql

CREATE OR REPLACE FUNCTION private.paused_line(p_space uuid, p_user uuid, p_at timestamp with time zone, OUT line text, OUT url text)
 RETURNS record
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  i public.miss_items;
  v_n integer := (select count(*) from private.overdue_items(p_space, p_user, p_at));
  v_day text;
begin
  if v_n = 0 then return; end if;
  -- Something to do comes before something to wait for, as on Today.
  select * into i from private.overdue_items(p_space, p_user, p_at) o order by o.status <> 'open', o.due_at, o.id limit 1;
  v_day := to_char(i.day, 'Dy FMDD Mon');
  if i.note = 'membership fee' and i.kind = 'donation' and exists (select 1 from public.subscriptions s where s.id = i.id) then
    line := (select 'Pay ' || private.money_text(p.amount_kobo, p.currency) || ' on your Membership page to tick again.'
               from public.subscriptions s join public.member_plans p on p.id = s.plan_id where s.id = i.id);
    url := '/you/membership';
    return;
  end if;
  url := '/today/item/' || i.id;
  -- A WhatsApp note waiting for an admin. If Muheez decides it no longer pauses ticking, private.overdue_items stops returning
  -- it and these two lines are never reached: nothing else here says it.
  if i.status <> 'open' then
    line := 'An admin is checking your voice note. You can tick again once they confirm it.';
    return;
  end if;
  line := case i.kind
            when 'donation' then format('Your donation proof for %s is overdue. Upload it to tick again.', v_day)
            when 'buddy_note' then format('Your voice note to %s for %s is overdue. Send it to tick again.',
              coalesce((select nullif(btrim(first_name), '') from public.profiles where id = i.member_id), 'your buddy'), v_day)
            else format('Your voice note for %s is overdue. Record it to tick again.', v_day) end
          || case when v_n = 2 then ' 1 more thing is overdue too.' when v_n > 2 then format(' %s more things are overdue too.', v_n - 1) else '' end;
end $function$;
