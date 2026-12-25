-- SPACES-EXIT, part 2: an owner closes their own group, and opens it again whenever they like (Reviewer, 22 Dec: "delete
-- nothing, and the owner can open it again at any time"). Never WMT.
--
-- Closing is the platform's pause (MT-05) with the owner's name on it: the group is 'suspended', so nobody can tick, join
-- or pay; nothing is missed, owed or charged; and opening it again makes the days it was closed free and moves every date
-- on by the same time. spaces.closed_by_owner says it was the owner, so they can open it. One WMT paused stays WMT's to open.
--
-- The work of both is moved, as it stands, out of platform_pause_space and platform_open_space into private.park_space and
-- private.unpark_space, which the platform and the owner now share. It is moved rather than retyped so a change made
-- to them first (FREE-DAYS, 20270222240000) comes along. A later change belongs in the shared ones. If the text has
-- changed, this stops.

alter table public.spaces add column closed_by_owner boolean not null default false;
comment on column public.spaces.closed_by_owner is 'SPACES-EXIT: suspended because its owner closed it, so its owner can open it again.';

-- The Supabase CLI runs every update in one session, so a helper left by an earlier one is still here: clear it before and after.
drop function if exists pg_temp.swap(text, text, text);
create function pg_temp.swap(p_def text, p_old text, p_new text) returns text language plpgsql as $$
begin
  if (length(p_def) - length(replace(p_def, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'SPACES-EXIT: the pause has changed; update this migration (%)', left(p_old, 80);
  end if;
  return replace(p_def, p_old, p_new);
end $$;

do $do$
declare d text;
begin
  d := pg_get_functiondef('public.platform_pause_space(uuid, text)'::regprocedure);
  d := pg_temp.swap(d, 'public.platform_pause_space(p_space uuid, p_reason text)
 RETURNS jsonb', 'private.park_space(p_space uuid)
 RETURNS void');
  d := pg_temp.swap(d, '  s public.spaces := private.platform_space(p_space, p_reason);
', '');
  d := pg_temp.swap(d, '  if s.status <> ''active'' then raise exception ''not_open'' using errcode = ''P0001''; end if;
', '');
  d := pg_temp.swap(d, '  perform private.platform_did(p_space, ''platform.paused'', p_reason, ''Your Space is paused'',
    s.name || '' is paused by WMT: '' || btrim(p_reason) || ''. Nothing is missed or charged while it’s paused.'');
', '');
  d := pg_temp.swap(d, '
  return public.platform_spaces();', '');
  execute d;

  d := pg_get_functiondef('public.platform_open_space(uuid, text)'::regprocedure);
  d := pg_temp.swap(d, 'public.platform_open_space(p_space uuid, p_reason text)', 'private.unpark_space(p_space uuid)');
  d := pg_temp.swap(d, '  s public.spaces := private.platform_space(p_space, p_reason);
', '  s public.spaces;
');
  d := pg_temp.swap(d, '  if s.status <> ''suspended'' then raise exception ''not_paused'' using errcode = ''P0001''; end if;
', '  select * into s from public.spaces where id = p_space;
');
  d := pg_temp.swap(d, 'set status = ''active'', paused_at = null', 'set status = ''active'', paused_at = null, closed_by_owner = false');
  d := pg_temp.swap(d, '  perform private.platform_did(p_space, ''platform.opened'', p_reason, ''Your Space is open again'',
    s.name || '' is open again. The days it was paused don’t count for anyone, and every open deadline has moved on by the same time.'',
    jsonb_build_object(''paused_at'', s.paused_at, ''free_from'', v_from, ''free_to'', v_to));
  return public.platform_spaces();', '  return jsonb_build_object(''paused_at'', s.paused_at, ''free_from'', v_from, ''free_to'', v_to);');
  execute d;
end $do$;

-- The platform's own two, as they were.
create or replace function public.platform_pause_space(p_space uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.spaces := private.platform_space(p_space, p_reason);
begin
  if s.status <> 'active' then raise exception 'not_open' using errcode = 'P0001'; end if;
  perform private.platform_did(p_space, 'platform.paused', p_reason, 'Your Space is paused',
    s.name || ' is paused by WMT: ' || btrim(p_reason) || '. Nothing is missed or charged while it’s paused.');
  perform private.park_space(p_space);
  return public.platform_spaces();
end;
$$;

create or replace function public.platform_open_space(p_space uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.spaces := private.platform_space(p_space, p_reason);
  v_open jsonb;
begin
  if s.status <> 'suspended' then raise exception 'not_paused' using errcode = 'P0001'; end if;
  v_open := private.unpark_space(p_space);
  perform private.platform_did(p_space, 'platform.opened', p_reason, 'Your Space is open again',
    s.name || ' is open again. The days it was paused don’t count for anyone, and every open deadline has moved on by the same time.', v_open);
  return public.platform_spaces();
end;
$$;

-- The owner's two. The row is locked, so closing twice, or closing while WMT pauses it, is one or the other.
create function private.own_space(p_space uuid)
returns public.spaces
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.spaces;
begin
  if not exists (select 1 from public.memberships where space_id = p_space and user_id = private.current_user_id() and role = 'owner' and status = 'active') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select * into s from public.spaces where id = p_space for update;
  if s.slug = 'wmt' then raise exception 'not_wmt' using errcode = 'P0001'; end if;
  return s;
end;
$$;

create function private.tell_group(p_space uuid, p_title text, p_body text, p_key text)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.queue_notification(p_space, m.user_id, 'system', left(p_title, 80), left(p_body, 200), '/today', p_key)
    from public.memberships m where m.space_id = p_space and m.status = 'active' and m.user_id is distinct from private.current_user_id()
$$;

create function public.close_space(p_space uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.spaces := private.own_space(p_space);
  v_log uuid;
begin
  if s.status <> 'active' then raise exception 'not_open' using errcode = 'P0001'; end if;
  -- The second sign-in step, as for every owner action. Opening again doesn't ask: a closed group's page is outside the
  -- admin pages, so its owner may not have been asked for it.
  if not private.has_role(p_space, '{owner}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.space_payouts where space_id = p_space and status in ('prepared', 'approved', 'sending')) then
    raise exception 'payout_in_progress' using errcode = 'P0001';
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'space.closed', 'spaces', p_space, '{}') returning id into v_log;
  perform private.tell_group(p_space, 'Your group has closed',
    s.name || ' is closed for now. Your record is kept, and nothing is missed or charged while it’s closed.', 'space-closed:' || v_log);
  perform private.park_space(p_space);
  update public.spaces set closed_by_owner = true where id = p_space;
end;
$$;

create function public.reopen_space(p_space uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.spaces := private.own_space(p_space);
  v_open jsonb;
  v_log uuid;
begin
  if s.status <> 'suspended' then raise exception 'not_closed' using errcode = 'P0001'; end if;
  if not s.closed_by_owner then raise exception 'paused_by_wmt' using errcode = 'P0001'; end if;
  v_open := private.unpark_space(p_space);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'space.reopened', 'spaces', p_space, v_open) returning id into v_log;
  perform private.tell_group(p_space, 'Your group is open again',
    s.name || ' is open again. The days it was closed don’t count, and any deadline has moved on by the same time.', 'space-reopened:' || v_log);
end;
$$;

-- For the page a closed group shows its members: was it its owner? (Not read with the list of groups, which every screen needs.)
create function public.closed_by_owner(p_space uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from public.spaces s where s.id = p_space and s.status = 'suspended' and s.closed_by_owner and private.is_member(s.id)) $$;

revoke all on function private.park_space(uuid), private.unpark_space(uuid), private.own_space(uuid), private.tell_group(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.close_space(uuid), public.reopen_space(uuid), public.closed_by_owner(uuid) from public, anon;
grant execute on function public.close_space(uuid), public.reopen_space(uuid), public.closed_by_owner(uuid) to authenticated;

drop function if exists pg_temp.swap(text, text, text);
