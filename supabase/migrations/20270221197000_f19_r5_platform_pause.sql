-- F19-R5 (F-19 review, #381): the platform pause always wins (Muheez, 13 Dec, via the Reviewer on #27).
--
-- F-13 (20270221128000) let a Space's own row win over the all-Spaces row in public.platform_flags,
-- so while the team paused payments_checkout or file_uploads for every Space (an incident), any
-- Space owner could switch it straight back on for their Space with set_feature_flag. That weakens
-- the kill switch the incident plan (F-21) relies on.
--
-- From now on:
--   * feature_enabled: an all-Spaces pause (platform_flags.enabled = false) is off for every Space,
--     whatever the Space's own row says. Otherwise the Space's row decides, then on.
--   * set_feature_flag: an owner can always turn a capability OFF for their Space. Turning it back ON
--     is refused ('platform_paused') while the all-Spaces pause is set, and nothing is written or
--     audited for the refused call.
-- No rows change. A Space row that already says enabled = true simply no longer overrides a pause.

create or replace function public.feature_enabled(p_key text, p_space uuid default null) returns boolean
language sql stable security invoker set search_path = '' as $$
  select case
    when exists (select 1 from public.platform_flags p where p.key = p_key and not p.enabled) then false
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
  if p_enabled and exists (select 1 from public.platform_flags p where p.key = p_key and not p.enabled) then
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
