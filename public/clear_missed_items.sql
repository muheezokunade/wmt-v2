-- public.clear_missed_items(p_space uuid, p_member uuid, p_day date, p_items uuid[])
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222165000_clear_missed_items.sql
--   20270222650000_clear_some.sql
--   20270222670000_undo_tells_buddy.sql

CREATE OR REPLACE FUNCTION public.clear_missed_items(p_space uuid, p_member uuid, p_day date, p_items uuid[] DEFAULT NULL::uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_admin uuid := private.current_user_id();
  v_item public.miss_items;
  v_people uuid[] := '{}';
  v_cleared integer := 0;
  v_own integer := 0;
  v_ids uuid[] := '{}';
  v_person uuid;
  v_kinds text;
  v_did text;
  v_left text;
begin
  perform private.require_admin(p_space);
  -- CLEAR-SOME: the whole day is held first, so a second admin waits and then sees what the first one left.
  perform 1 from public.miss_items where space_id = p_space and member_id = p_member and day = p_day order by id for update;
  if p_items is not null and (cardinality(p_items) = 0 or exists (
       select 1 from unnest(p_items) x
        where not exists (select 1 from public.miss_items i where i.id = x and i.space_id = p_space and i.member_id = p_member and i.day = p_day))) then
    raise exception 'wrong_items' using errcode = 'P0001';
  end if;
  for v_item in
    select * from public.miss_items
     where space_id = p_space and member_id = p_member and day = p_day and status in ('open', 'submitted') and (p_items is null or id = any (p_items)) order by id for update
  loop
    if v_item.owner_id = v_admin then
      v_own := v_own + 1;
      continue;
    end if;
    if v_item.status = 'open' then
      update public.miss_items set status = 'void', voided_at = now(), cleared_at = now() where id = v_item.id;
    else
      update public.miss_items set status = 'confirmed', confirmed_at = now(), confirmed_by = v_admin, cleared_at = now() where id = v_item.id;
      if v_item.kind = 'donation' and v_item.file_id is not null then
        perform private.set_file_retention_from_confirmation(v_item.file_id, now());
      end if;
    end if;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p_space, v_admin, 'miss_item.cleared', 'miss_items', v_item.id,
            jsonb_build_object('kind', v_item.kind, 'member', p_member, 'day', p_day, 'was', v_item.status));
    v_cleared := v_cleared + 1;
    v_ids := v_ids || v_item.id;
    if not v_item.owner_id = any (v_people) then v_people := v_people || v_item.owner_id; end if;
  end loop;
  if v_cleared = 0 then
    raise exception '%', case when v_own > 0 then 'own_item' else 'nothing_owed' end using errcode = 'P0001';
  end if;

  foreach v_person in array v_people loop
    with mine as (
      select i.*, case i.kind when 'donation' then '₦' || to_char(coalesce(i.amount_kobo, 0) / 100, 'FM999,999,999') || ' donation' else 'voice note' end as words,
             i.due_at at time zone private.member_time_zone(p_space, v_person) as due
        from public.miss_items i where i.space_id = p_space and i.member_id = p_member and i.day = p_day and i.owner_id = v_person)
    select string_agg(m.kind::text, '+' order by m.kind) filter (where m.id = any (v_ids)),
           string_agg(m.words, ' and ' order by m.kind) filter (where m.id = any (v_ids)),
           string_agg(case when m.status = 'submitted' then format('Your %s is with an admin to check.', m.words)
                           when exists (select 1 from private.overdue_items(p_space, v_person, private.rules_now()) o where o.id = m.id)
                             then format('Still owed: your %s. It''s late, so ticking stays paused until it''s done.', m.words)
                           when m.due_at <= private.rules_now() then format('Still owed: your %s.', m.words)
                           else format('Still owed: your %s, by %s.', m.words,
                                       replace(lower(to_char(m.due, 'FMHH12:MIam')), ':00', '') || to_char(m.due, ' Dy FMDD Mon')) end, ' ' order by m.kind)
             filter (where m.status in ('open', 'submitted'))
      into v_kinds, v_did, v_left from mine m;
    -- What's left makes it a notice of its own: clearing the rest later sends another.
    -- The title says what was cleared, so what they still owe is what shows of the line under it.
    perform private.queue_notification(p_space, v_person, 'system',
              case when v_left is null and v_person = p_member then 'Cleared by an admin' else upper(left(v_did, 1)) || substr(v_did, 2) || ' cleared for ' || to_char(p_day, 'Dy FMDD Mon') end,
              coalesce(left(v_left, 200), case when v_person <> p_member then 'You no longer owe it. It was for your buddy''s missed day.' end, 'You no longer owe anything for the missed day on ' || to_char(p_day, 'Dy FMDD Mon') || '.'),
              '/today', 'miss-cleared:' || p_member || ':' || p_day || ':' || v_person || case when v_left is null then '' else ':' || v_kinds end, true);
  end loop;
  return jsonb_build_object('cleared', v_cleared, 'kept_own', v_own);
end;
$function$;
