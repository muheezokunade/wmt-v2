-- F-13 (#266): switches that pause a risky capability without a deploy, for every Space or one.
--
-- Until now the only switch was LIVE_WORKERS in deploy.yml: a build-time list of production Workers,
-- changed only by a new production build. space_settings.module_* are product choices a Space
-- makes, not an emergency stop. This adds operations switches, enforced in the database so no app
-- build or Worker can go round them:
--   payments_checkout  a member starting a checkout or a card update (a pending payment with no saved
--                      card behind it, which is what opens a Paystack checkout). Renewals charge a
--                      saved card (payment_method_id set) and are not paused by this key.
--   file_uploads       a new uploaded file (voice notes, reflections, attachments)
-- A refusal is `feature_paused` (SQLSTATE PT503, so PostgREST answers 503), with the key in DETAIL.
-- Missing row = on. A Space's own row (public.feature_flags) wins over the all-Spaces row
-- (public.platform_flags). All-Spaces rows: the service role only, as
-- docs/runbooks/deployment-safety.md says. A Space's row: set_feature_flag, by that Space's owner at
-- aal2, with an audit_log row.

-- The all-Spaces switches (no space_id: they are platform settings, like webhook_events).
create table public.platform_flags (
  key         text primary key check (key in ('payments_checkout', 'file_uploads')),
  enabled     boolean not null,
  reason      text not null check (length(btrim(reason)) between 3 and 300),
  updated_at  timestamptz not null default now()
);
-- One Space's switches. A Space's row wins over the all-Spaces row.
create table public.feature_flags (
  space_id    uuid not null references public.spaces (id) on delete cascade,
  key         text not null check (key in ('payments_checkout', 'file_uploads')),
  enabled     boolean not null,
  reason      text not null check (length(btrim(reason)) between 3 and 300),
  updated_by  uuid,
  updated_at  timestamptz not null default now(),
  primary key (space_id, key)
);

alter table public.platform_flags enable row level security;
alter table public.feature_flags enable row level security;
revoke all on public.platform_flags, public.feature_flags from public, anon, authenticated;
grant select on public.platform_flags, public.feature_flags to authenticated;
grant all on public.platform_flags, public.feature_flags to service_role;
create policy platform_flags_select on public.platform_flags for select to authenticated using (true);
create policy feature_flags_select on public.feature_flags for select to authenticated
  using (private.is_member(space_id));

-- Whether a capability is on: the Space's row, then the all-Spaces row, then on. Security invoker:
-- the enforcement triggers (security definer) see every row; a signed-in caller sees the rows RLS
-- shows them (the all-Spaces switches and their own Spaces').
create function public.feature_enabled(p_key text, p_space uuid default null) returns boolean
language sql stable security invoker set search_path = '' as $$
  select coalesce(
    (select f.enabled from public.feature_flags f where f.key = p_key and f.space_id = p_space),
    (select p.enabled from public.platform_flags p where p.key = p_key),
    true)
$$;
revoke all on function public.feature_enabled(text, uuid) from public, anon;
grant execute on function public.feature_enabled(text, uuid) to authenticated, service_role;

create function private.feature_refuse(p_key text) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception 'feature_paused' using errcode = 'PT503', detail = p_key,
    hint = 'Paused by the team for now. Please try again later.';
end $$;

-- A Space owner (aal2) switches a capability for their own Space. Audited.
create function public.set_feature_flag(p_space uuid, p_key text, p_enabled boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old boolean;
begin
  if p_space is null or not private.has_role(p_space, '{owner}') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select enabled into v_old from public.feature_flags where key = p_key and space_id = p_space;
  insert into public.feature_flags (space_id, key, enabled, reason, updated_by)
  values (p_space, p_key, p_enabled, p_reason, private.current_user_id())
  on conflict (space_id, key) do update set enabled = excluded.enabled, reason = excluded.reason, updated_by = excluded.updated_by, updated_at = now();
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'feature_flag.set', 'feature_flags', null,
          jsonb_build_object('key', p_key, 'from', v_old, 'to', p_enabled, 'reason', p_reason));
end $$;
revoke all on function public.set_feature_flag(uuid, text, boolean, text) from public, anon;
grant execute on function public.set_feature_flag(uuid, text, boolean, text) to authenticated;

-- Enforcement --------------------------------------------------------------------------------
create function private.payments_feature_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'pending' and new.payment_method_id is null and not coalesce(new.recorded_manually, false)
     and not public.feature_enabled('payments_checkout', new.space_id) then
    perform private.feature_refuse('payments_checkout');
  end if;
  return new;
end $$;
create trigger payments_feature_guard before insert on public.payments
  for each row execute function private.payments_feature_guard();

create function private.files_feature_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.feature_enabled('file_uploads', new.space_id) then
    perform private.feature_refuse('file_uploads');
  end if;
  return new;
end $$;
create trigger files_feature_guard before insert on public.files
  for each row execute function private.files_feature_guard();

revoke all on function private.feature_refuse(text), private.payments_feature_guard(), private.files_feature_guard()
  from public, anon, authenticated;
