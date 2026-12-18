-- AUD2-08 (#27, re-audit 18 Dec): a missing all-Spaces switch row means OFF, for every platform switch.
-- feature_enabled treated a missing platform_flags row as on (F-13), while payouts, WhatsApp, the merch store and
-- platform plans read it as off. A deleted or never-made row could so switch a feature on for everyone.
--   * The two emergency stops that are on today only because they have no row (payments_checkout, file_uploads)
--     get a row saying on, first, so nothing that works now stops. A row that already exists (a pause in force)
--     is left exactly as it is.
--   * feature_enabled: off unless the all-Spaces row exists and says on; then a Space's own row can turn it off for
--     itself, as before (F19-R5).
--   * set_feature_flag: an owner can't turn a capability on for her Space unless the all-Spaces row says on.
--   * To pause for every Space, set enabled = false as before. Deleting the row now also pauses it.

insert into public.platform_flags (key, enabled, reason) values
  ('payments_checkout', true, 'On: F-13 emergency stop. Set enabled = false to pause checkouts for every Space.'),
  ('file_uploads', true, 'On: F-13 emergency stop. Set enabled = false to pause uploads for every Space.')
on conflict (key) do nothing;

create or replace function public.feature_enabled(p_key text, p_space uuid default null) returns boolean
language sql stable security invoker set search_path = '' as $$
  select case
    when not exists (select 1 from public.platform_flags p where p.key = p_key and p.enabled) then false
    else coalesce(
      (select f.enabled from public.feature_flags f where f.key = p_key and f.space_id = p_space),
      true)
  end
$$;

create or replace function public.set_feature_flag(p_space uuid, p_key text, p_enabled boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old boolean;
begin
  if p_space is null or not private.has_role(p_space, '{owner}') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- AUD2-08: on only where the team has it on for every Space; a missing row counts as off.
  if p_enabled and not exists (select 1 from public.platform_flags p where p.key = p_key and p.enabled) then
    raise exception 'platform_paused' using errcode = '42501', detail = p_key,
      hint = 'The team has paused this for every Space. You can turn it back on once that pause ends.';
  end if;
  select enabled into v_old from public.feature_flags where key = p_key and space_id = p_space;
  insert into public.feature_flags (space_id, key, enabled, reason, updated_by)
  values (p_space, p_key, p_enabled, p_reason, private.current_user_id())
  on conflict (space_id, key) do update set enabled = excluded.enabled, reason = excluded.reason, updated_by = excluded.updated_by, updated_at = now();
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'feature_flag.set', 'feature_flags', null,
          jsonb_build_object('key', p_key, 'from', v_old, 'to', p_enabled, 'reason', p_reason));
end $$;

revoke all on function public.feature_enabled(text, uuid) from public, anon;
grant execute on function public.feature_enabled(text, uuid) to authenticated, service_role;
revoke all on function public.set_feature_flag(uuid, text, boolean, text) from public, anon;
grant execute on function public.set_feature_flag(uuid, text, boolean, text) to authenticated;
