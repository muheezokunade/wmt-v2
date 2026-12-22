-- One-off (Muheez, 22 Dec: "clear all penalties. Everybody that has penalty on the new app, please clear them").
-- Everything WMT's members still owe for missed days is cleared, whoever owes it and whenever it was due:
--   * not handed in yet (voice notes, buddies' notes, donations): cancelled, as when a day stops counting as missed;
--   * handed in and waiting for an admin: confirmed, as if an admin had tapped Confirm, so the voice note itself stays.
-- What was already confirmed or paid with coins is left alone. The missed days stay in each member's history, and a
-- membership fee isn't a penalty. Counts only. A day missed from tonight on asks for its own items, as the rules say.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_why constant text := 'Owner''s decision, 22 Dec: everything owed for missed days cleared';
  v_item public.miss_items;
  v_cancelled integer := 0;
  v_confirmed integer := 0;
  v_people uuid[] := '{}';
begin
  if v_space is null then raise exception 'no WMT group: nothing changed'; end if;
  for v_item in
    select * from public.miss_items where space_id = v_space and status in ('open', 'submitted') order by id for update
  loop
    if v_item.status = 'open' then
      update public.miss_items set status = 'void', voided_at = now() where id = v_item.id;
      v_cancelled := v_cancelled + 1;
    else
      update public.miss_items set status = 'confirmed', confirmed_at = now() where id = v_item.id;
      if v_item.kind = 'donation' and v_item.file_id is not null then
        perform private.set_file_retention_from_confirmation(v_item.file_id, now());
      end if;
      v_confirmed := v_confirmed + 1;
    end if;
    v_people := v_people || v_item.owner_id;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (v_space, null, case when v_item.status = 'open' then 'miss_item.voided' else 'miss_item.confirmed' end, 'miss_items', v_item.id,
            jsonb_build_object('why', v_why, 'kind', v_item.kind, 'day', v_item.day, 'member', v_item.member_id));
  end loop;
  if exists (select 1 from public.miss_items where space_id = v_space and status in ('open', 'submitted')) then
    raise exception 'something is still owed: nothing changed';
  end if;
  raise notice 'cleared for % people: % not handed in (cancelled), % handed in (confirmed)',
    (select count(distinct p) from unnest(v_people) p), v_cancelled, v_confirmed;
end $$;
commit;
