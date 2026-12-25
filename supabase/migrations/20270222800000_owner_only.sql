-- OWNER-ONLY (Muheez, 24 Dec; Reviewer, #830): money, contact details and setup are the owner's. Admins look after members.
--   * Owner only: payments (the page, amounts, refunds, disputes, plans), membership amounts, dates of payment and receipts,
--     emails and WhatsApp numbers (Members, Who signed up, event registrations, every CSV),
--     free days, deactivating and reactivating, making invites, and the log of admin actions.
--   * Admins keep everything else: members' week, family, buddy and streak, missed days, slept-off days, families and buddies,
--     reported posts, problems, the coin shop, pause and action requests (with the reason, and any photo as before: Muheez,
--     24 Dec) and the merch store's orders, which
--     never carried a buyer's phone or address for them.
--   * Admins see a membership's state only (active, free days, not paid, paused), and how many registered for an event.
--   * One WhatsApp number at a time: an admin can show one member's number. Each look goes in the log, and an admin can look
--     at 20 in 24 hours.
-- The database decides: row policies and functions refuse an admin. Nothing changes for the owner, for a member's own data,
-- or for moderators. No row is changed here.
-- Functions are changed in place, and each change stops this update if the function no longer reads as expected.

create or replace function private.is_owner(p_space uuid)
returns boolean
language sql
stable
set search_path = ''
as $$ select private.has_role(p_space, '{owner}') $$;
revoke execute on function private.is_owner(uuid) from public, anon;
grant execute on function private.is_owner(uuid) to authenticated, service_role;

create or replace function private.require_owner(p_space uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not private.has_role(p_space, '{owner}') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
end;
$$;
revoke execute on function private.require_owner(uuid) from public, anon;
grant execute on function private.require_owner(uuid) to authenticated, service_role;

-- Who sees the photo with a request (to pause, or to change an action): the one place this is decided, for both requests,
-- their lists and the files Worker. The owner and admins, as before (Muheez, 24 Dec; Reviewer, #830 17:02). If that changes,
-- change it here and nowhere else.
create or replace function private.sees_request_photo(p_space uuid)
returns boolean
language sql
stable
set search_path = ''
as $$ select private.has_role(p_space, '{owner,admin}') $$;
revoke execute on function private.sees_request_photo(uuid) from public, anon;
grant execute on function private.sees_request_photo(uuid) to authenticated, service_role;

-- Replaces p_old, which must be there exactly once, with p_new in a function's definition.
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'OWNER-ONLY: % has changed; update this migration', p_fn;
  end if;
  execute replace(def, p_old, p_new);
end $$;

-- 1. Row policies: what an owner or admin could read is now the owner's. Each policy must still say owner-or-admin exactly once.
create or replace function pg_temp.owner_policy(p_table text, p_policy text) returns void language plpgsql as $$
declare
  v_old constant text := 'private.has_role(space_id, ''{owner,admin}''::space_role[])';
  v_new constant text := 'private.has_role(space_id, ''{owner}''::space_role[])';
  v_qual text;
  v_check text;
  v_sql text;
begin
  select qual, with_check into v_qual, v_check from pg_policies where schemaname = 'public' and tablename = p_table and policyname = p_policy;
  -- A write rule that's gone lets nobody write that way, the owner included: the app's own functions do it. Nothing to change.
  if not found and p_policy in ('memberships_update', 'invites_insert', 'invites_update') then return; end if;
  if not found or (length(coalesce(v_qual, '') || coalesce(v_check, '')) - length(replace(coalesce(v_qual, '') || coalesce(v_check, ''), v_old, '')))
                  / length(v_old) not in (1, 2) then
    raise exception 'OWNER-ONLY: policy % on % has changed; update this migration', p_policy, p_table;
  end if;
  v_sql := format('alter policy %I on public.%I', p_policy, p_table);
  if v_qual is not null then v_sql := v_sql || format(' using (%s)', replace(v_qual, v_old, v_new)); end if;
  if v_check is not null then v_sql := v_sql || format(' with check (%s)', replace(v_check, v_old, v_new)); end if;
  execute v_sql;
end $$;

-- The photo with a pause request: its member, and whoever sees_request_photo() lets in. The files Worker gives a link only
-- where this policy lets the person read the file.
create or replace function pg_temp.files_policy() returns void language plpgsql as $$
declare
  v_old constant text := '((kind <> ALL (ARRAY[''journal_note''::text, ''journal_image''::text])) AND private.has_role(space_id, ''{owner,admin}''::space_role[]))';
  v_new constant text := '((kind <> ALL (ARRAY[''journal_note''::text, ''journal_image''::text, ''pause_photo''::text])) AND private.has_role(space_id, ''{owner,admin}''::space_role[])) OR ((kind = ''pause_photo''::text) AND private.sees_request_photo(space_id))';
  v_qual text := (select qual from pg_policies where schemaname = 'public' and tablename = 'files' and policyname = 'files_select');
begin
  if v_qual is null or (length(v_qual) - length(replace(v_qual, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'OWNER-ONLY: policy files_select has changed; update this migration';
  end if;
  execute format('alter policy files_select on public.files using (%s)', replace(v_qual, v_old, v_new));
end $$;

-- Every policy change in one statement, before anything else changes, and all or nothing. Changing a policy needs its table
-- to itself for a moment, so each try waits at most 400ms for a table. If any table is busy, the whole try is undone and
-- nothing stays held (a table already changed isn't kept waiting while the next is waited for); then it tries again. After
-- 60 seconds in all it stops with P0001, nothing changed, with or without a transaction around the file. Running it again is
-- safe.
do $$
declare
  v_before text := current_setting('lock_timeout');
  v_until timestamptz := clock_timestamp() + interval '60 seconds';
begin
  loop
    begin
      perform set_config('lock_timeout', '400ms', true);
      perform pg_temp.owner_policy(t, p) from (values
        -- Money: payments, refunds, disputes, receipts, memberships' amounts and dates, the group's plan.
        ('payments', 'payments_select'), ('refunds', 'refunds_select'), ('payment_reconciliations', 'payment_reconciliations_select'),
        -- Not payment_methods: since 555006 (Thursday) only the card's own member reads it, admins never did after that.
        ('billing_customers', 'billing_customers_select'), ('invoices', 'invoices_select'),
        ('subscriptions', 'subscriptions_select'), ('membership_exits', 'membership_exits_select'),
        ('space_platform_plans', 'space_platform_plans_select'), ('friend_invites', 'friend_invites_select'),
        -- Setup: invites, deactivating, and the log of admin actions.
        ('invites', 'invites_select'), ('invites', 'invites_insert'), ('invites', 'invites_update'),
        ('member_deactivations', 'member_deactivations_select'), ('memberships', 'memberships_update'),
        ('audit_log', 'audit_log_select')
      ) as x(t, p);
      perform pg_temp.files_policy();
      exit;
    exception when lock_not_available then
      if clock_timestamp() > v_until then
        raise exception 'OWNER-ONLY: a table stayed in use too long; run this update again' using errcode = 'P0001';
      end if;
      perform pg_sleep(0.1);
    end;
  end loop;
  perform set_config('lock_timeout', v_before, true);
end $$;

-- 2. The owner's alone: the payments page and a member's amounts, refunds, settling an exit, plans, free days, deactivating
--    and reactivating.
select pg_temp.patch('public.admin_payment_overview(uuid)'::regprocedure,
  'perform private.require_admin(p_space);', 'perform private.require_owner(p_space); /* OWNER-ONLY */');
select pg_temp.patch('public.admin_membership_due(uuid,uuid)'::regprocedure,
  'if not private.has_role(p_space, ''{owner,admin}'') then', 'if not private.has_role(p_space, ''{owner}'') then /* OWNER-ONLY */');
select pg_temp.patch('public.admin_settle_membership_exit(uuid,uuid,text,text)'::regprocedure,
  'perform private.require_admin(p_space);', 'perform private.require_owner(p_space); /* OWNER-ONLY */');
select pg_temp.patch('public.reserve_admin_refund(uuid,uuid,uuid,text)'::regprocedure,
  'and status = ''active'' and role in (''owner'', ''admin'')) then', 'and status = ''active'' and role = ''owner'') then /* OWNER-ONLY */');
select pg_temp.patch('public.member_plan_history(uuid)'::regprocedure,
  'and private.has_role(p_space, ''{owner,admin}'')', 'and private.has_role(p_space, ''{owner}'') /* OWNER-ONLY */');
select pg_temp.patch('public.space_plan(uuid)'::regprocedure,
  'if not (private.has_role(p_space, ''{owner,admin}'') or private.is_platform_operator()) then',
  'if not (private.has_role(p_space, ''{owner}'') or private.is_platform_operator()) then /* OWNER-ONLY */');
select pg_temp.patch('public.add_free_day(uuid,date,text)'::regprocedure,
  'if not private.has_role(p_space, ''{owner,admin}'') then', 'if not private.has_role(p_space, ''{owner}'') then /* OWNER-ONLY */');
select pg_temp.patch('public.remove_free_day(uuid,date)'::regprocedure,
  'if not private.has_role(p_space, ''{owner,admin}'') then', 'if not private.has_role(p_space, ''{owner}'') then /* OWNER-ONLY */');
select pg_temp.patch('public.deactivate_member(uuid,uuid,text)'::regprocedure,
  'perform private.require_admin(p_space);', 'perform private.require_owner(p_space); /* OWNER-ONLY */');
select pg_temp.patch('public.reactivate_member(uuid,uuid,uuid)'::regprocedure,
  'perform private.require_admin(p_space);', 'perform private.require_owner(p_space); /* OWNER-ONLY */');

-- 3. Shared lists, without what is the owner's.
-- Members: no email for an admin, and a membership's state without its dates.
select pg_temp.patch('public.admin_members(uuid)'::regprocedure,
  'select m.user_id, p.first_name, p.gender, u.email, m.role,',
  'select m.user_id, p.first_name, p.gender, case when v_owner then u.email end as email, m.role, /* OWNER-ONLY */');
select pg_temp.patch('public.admin_members(uuid)'::regprocedure,
  'sub.status as subscription_status, sub.trial_ends_at, sub.current_period_end, sub.grace_ends_at,',
  'sub.status as subscription_status, case when v_owner then sub.trial_ends_at end as trial_ends_at,
               case when v_owner then sub.current_period_end end as current_period_end,
               case when v_owner then sub.grace_ends_at end as grace_ends_at,');
select pg_temp.patch('public.admin_members(uuid)'::regprocedure,
  'v_now timestamptz := private.rules_now();',
  'v_now timestamptz := private.rules_now();
  v_owner boolean := private.is_owner(p_space);');

-- Who signed up: names and what they chose for an admin, not their email or WhatsApp number.
select pg_temp.patch('public.admin_season_signups(uuid)'::regprocedure,
  '''email'', r.email, ''whatsapp'', r.whatsapp,',
  '''email'', case when private.is_owner(p_space) then r.email end, ''whatsapp'', case when private.is_owner(p_space) then r.whatsapp end, /* OWNER-ONLY */');

-- An event's registrations: how many for an admin; the people for the owner.
select pg_temp.patch('public.admin_event_registrations(text)'::regprocedure,
  'from public.event_registrations r where r.event_key = p_event), ''[]''::jsonb));',
  'from public.event_registrations r where r.event_key = p_event and private.is_owner(v_space)), ''[]''::jsonb)); /* OWNER-ONLY */');

-- A pause request: the reason, and the photo for whoever sees_request_photo() lets in.
select pg_temp.patch('public.pause_requests_for_admin(uuid)'::regprocedure,
  '''photo_file_id'', r.photo_file_id,',
  '''photo_file_id'', case when private.sees_request_photo(p_space) then r.photo_file_id end, /* OWNER-ONLY */');

-- The same for a request to change or delete an action: its photo is the same kind of file.
select pg_temp.patch('public.action_requests_for_admin(uuid)'::regprocedure,
  '''photo_file_id'', r.photo_file_id,',
  '''photo_file_id'', case when private.sees_request_photo(p_space) then r.photo_file_id end, /* OWNER-ONLY */');

-- 4. One WhatsApp number at a time, from a member's page. Each look goes in the log the owner reads, without the number.
--    The owner sees every number; an admin, 20 in 24 hours.
create function public.member_whatsapp(p_space uuid, p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_user_id();
  v_owner boolean := private.is_owner(p_space);
  v_phone text;
begin
  perform private.require_admin(p_space);
  if not exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = p_user) then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;
  if not v_owner then
    perform pg_advisory_xact_lock(hashtext('member_whatsapp:' || v_me::text));
    if (select count(*) from public.audit_log a where a.space_id = p_space and a.actor_id = v_me and a.action = 'member.whatsapp_shown'
          and a.created_at > now() - interval '24 hours') >= 20 then
      raise exception 'whatsapp_limit' using errcode = 'P0001';
    end if;
  end if;
  select c.phone into v_phone from public.whatsapp_contacts c
   where c.user_id = p_user and c.verified_at is not null and c.stopped_at is null
   order by c.verified_at desc limit 1;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_me, 'member.whatsapp_shown', 'profiles', p_user, jsonb_build_object('found', v_phone is not null));
  return jsonb_build_object('whatsapp', v_phone,
    'left_today', case when v_owner then null else 20 - (select count(*) from public.audit_log a where a.space_id = p_space and a.actor_id = v_me
                                                           and a.action = 'member.whatsapp_shown' and a.created_at > now() - interval '24 hours') end);
end;
$$;
revoke execute on function public.member_whatsapp(uuid, uuid) from public, anon;
grant execute on function public.member_whatsapp(uuid, uuid) to authenticated;

-- The helpers leave with this update: a release applies every pending update in one session.
drop function pg_temp.patch(regprocedure, text, text);
drop function pg_temp.owner_policy(text, text);
drop function pg_temp.files_policy();
