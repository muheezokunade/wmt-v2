-- CARD-02: turns on the six extra share cards for every Space (`more_share_cards`), with a line in the audit log.
-- On production it needs Muheez's explicit yes (given 26 Dec, after seeing the six cards). Run it after 23:10 Lagos.
-- Nothing is shared by this: a member still has to tap Share, and can hide the worship cards in Settings.
-- A second run changes nothing. To turn them off again: share-cards-off.sql.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
begin
  if v_space is null then raise exception 'SHARE-CARDS: the WMT Space was not found'; end if;
  if not exists (select 1 from public.platform_flags where key = 'more_share_cards') then
    raise exception 'SHARE-CARDS: the switch is missing';
  end if;
  update public.platform_flags set enabled = true, reason = 'On: six more share cards (Muheez, 26 Dec)', updated_at = now()
   where key = 'more_share_cards' and not enabled;
  if found then
    insert into public.audit_log (space_id, actor_id, action, target_table, details)
    values (v_space, null, 'platform_flag.set', 'platform_flags',
            jsonb_build_object('key', 'more_share_cards', 'from', false, 'to', true, 'reason', 'Muheez, 26 Dec', 'by', 'one-off'));
  end if;
  if not public.feature_enabled('more_share_cards', v_space) then
    raise exception 'SHARE-CARDS: still off for WMT: its own switch (feature_flags) says off';
  end if;
end $$;
commit;
select public.feature_enabled('more_share_cards', (select id from public.spaces where slug = 'wmt')) as share_cards_on,
       (select count(*) from public.audit_log where action = 'platform_flag.set' and details ->> 'key' = 'more_share_cards') as audit_lines;
