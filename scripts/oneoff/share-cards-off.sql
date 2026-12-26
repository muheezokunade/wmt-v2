-- CARD-02: turns the six extra share cards off again (`more_share_cards`), with a line in the audit log.
-- On production it needs Muheez's explicit yes. It works at any time, and a second run changes nothing.
-- Goals for the year stay saved. Pictures a member has already shared are theirs.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
begin
  update public.platform_flags set enabled = false, reason = 'Off again: six more share cards (Muheez)', updated_at = now()
   where key = 'more_share_cards' and enabled;
  if found then
    insert into public.audit_log (space_id, actor_id, action, target_table, details)
    values (v_space, null, 'platform_flag.set', 'platform_flags',
            jsonb_build_object('key', 'more_share_cards', 'from', true, 'to', false, 'reason', 'Muheez', 'by', 'one-off'));
  end if;
  if public.feature_enabled('more_share_cards', v_space) then raise exception 'SHARE-CARDS: still on'; end if;
end $$;
commit;
select public.feature_enabled('more_share_cards', (select id from public.spaces where slug = 'wmt')) as share_cards_on,
       (select count(*) from public.audit_log where action = 'platform_flag.set' and details ->> 'key' = 'more_share_cards') as audit_lines;
