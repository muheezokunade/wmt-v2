-- ONBOARDING-NOTICE (Reviewer, #830 29 Dec 11:38; Muheez asked): the community assistant's mailbox gets a short email
-- when someone joins, finishes Welcome, or gets stuck, so it can help when that person messages first. BUILT SWITCHED OFF.
--
-- * One row per event in private.onboarding_notices: joined (a new membership as a member), finished (Welcome's
--   completed_at set for the first time), stuck (24 hours after joining, still unfinished, still an active member).
--   Unique on Space + member + kind: a repeat, or two at the same moment, makes nothing.
-- * Nobody who came from the old app, and nobody who joined before the switch went on (the switch's own updated_at).
-- * Writing a row never stops a sign-up or Welcome: any fault is swallowed and counted (private.onboarding_notice_faults).
-- * claim_onboarding_notices / report_onboarding_notice, for the service role only (as claim_emails). Three tries at most,
--   15 minutes then an hour apart; a claim never reported is taken again after 10 minutes and has used its try. At most
--   50 claims a Lagos day: sign-in codes share the same mail allowance and come first.
-- * What a claim gives the Worker is the whole email, field by field: username, member id, when they joined, the stage,
--   steps left, the last four digits of their WhatsApp number (or none), and the member's path in Admin. Nothing else:
--   never the full number, email, Welcome's focus or blockers, goals, days, payments or names of others.
-- * Off by default, behind the platform switch `onboarding_notice` (scripts/oneoff/onboarding-notice-on.sql). Off: no new
--   rows and nothing claimed. Rows go with the account (profiles, on delete cascade) and after 90 days (the hourly job).
-- * The Worker has its own switch too (ONBOARDING_NOTICE_SEND) and sends through its own transport, never EMAIL_SEND's.
-- Undo: scripts/oneoff/2027-01-onboarding-notice-undo.sql.

select private.allow_feature_flag('onboarding_notice', 'ONBOARDING-NOTICE: off until Muheez says yes to the test results');

create table private.onboarding_notices (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null references public.spaces (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (kind in ('joined', 'finished', 'stuck')),
  made_at     timestamptz not null,
  status      text not null default 'waiting' check (status in ('waiting', 'claimed', 'sent', 'pretend', 'failed')),
  tries       smallint not null default 0 check (tries between 0 and 3),
  next_try_at timestamptz not null,
  claimed_at  timestamptz,
  last_error  text check (char_length(last_error) <= 300),
  sent_at     timestamptz,
  constraint onboarding_notices_once unique (space_id, user_id, kind)
);
create index onboarding_notices_due on private.onboarding_notices (next_try_at) where status in ('waiting', 'claimed');
create index onboarding_notices_user on private.onboarding_notices (user_id);
comment on table private.onboarding_notices is
  'ONBOARDING-NOTICE: one row per joined/finished/stuck event, for the community assistant''s mailbox. Service role only, through claim/report.';
alter table private.onboarding_notices enable row level security;
revoke all on private.onboarding_notices from public, anon, authenticated, service_role;

-- How many claims a Lagos day has used (the 50 a day), and how many faults were swallowed.
create table private.onboarding_notice_days (
  day     date primary key,
  claimed integer not null default 0 check (claimed >= 0),
  faults  integer not null default 0 check (faults >= 0)
);
alter table private.onboarding_notice_days enable row level security;
revoke all on private.onboarding_notice_days from public, anon, authenticated, service_role;

create function private.onboarding_notice_day() returns date
language sql stable set search_path = '' as $$
  select (private.rules_now() at time zone 'Africa/Lagos')::date
$$;

-- When the switch went on, or null while it's off.
create function private.onboarding_notice_since(p_space uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select p.updated_at from public.platform_flags p
   where p.key = 'onboarding_notice' and p.enabled and public.feature_enabled('onboarding_notice', p_space)
$$;

-- One event. Never raises: a fault is counted and the sign-up or Welcome goes on.
create function private.onboarding_notice_event(p_space uuid, p_user uuid, p_kind text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_since timestamptz;
  v_joined timestamptz;
begin
  v_since := private.onboarding_notice_since(p_space);
  if v_since is null then return; end if;
  select m.created_at into v_joined from public.memberships m
   where m.space_id = p_space and m.user_id = p_user and m.status = 'active' and m.role = 'member';
  if v_joined is null or v_joined < v_since then return; end if;
  if exists (select 1 from public.onboarding o where o.space_id = p_space and o.user_id = p_user and o.from_old_app)
     or exists (select 1 from migration.id_map x where x.old_table = 'users' and x.new_id = p_user) then
    return;
  end if;
  insert into private.onboarding_notices (space_id, user_id, kind, made_at, next_try_at)
  values (p_space, p_user, p_kind, private.rules_now(), private.rules_now())
  on conflict on constraint onboarding_notices_once do nothing;
exception when others then
  begin
    insert into private.onboarding_notice_days as d (day, faults) values (private.onboarding_notice_day(), 1)
    on conflict (day) do update set faults = d.faults + 1;
  exception when others then
    null; -- even the count failed: the sign-up still goes on
  end;
end;
$$;
revoke all on function private.onboarding_notice_event(uuid, uuid, text) from public, anon, authenticated, service_role;

create function private.onboarding_notice_joined() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if new.role = 'member' and new.status = 'active' then
      perform private.onboarding_notice_event(new.space_id, new.user_id, 'joined');
    end if;
  exception when others then null;
  end;
  return null;
end;
$$;
revoke all on function private.onboarding_notice_joined() from public, anon, authenticated, service_role;
create trigger memberships_onboarding_notice after insert on public.memberships
  for each row execute function private.onboarding_notice_joined();

create function private.onboarding_notice_finished() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if new.completed_at is not null and (tg_op = 'INSERT' or old.completed_at is null) then
      perform private.onboarding_notice_event(new.space_id, new.user_id, 'finished');
    end if;
  exception when others then null;
  end;
  return null;
end;
$$;
revoke all on function private.onboarding_notice_finished() from public, anon, authenticated, service_role;
create trigger onboarding_onboarding_notice after insert or update of completed_at on public.onboarding
  for each row execute function private.onboarding_notice_finished();

-- The hourly job: who is stuck (24 hours in, unfinished, still an active member), and rows over 90 days old go.
create function private.onboarding_notice_hourly() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := private.rules_now();
  v_new integer := 0;
  r record;
begin
  delete from private.onboarding_notices where made_at < v_now - interval '90 days';
  delete from private.onboarding_notice_days where day < private.onboarding_notice_day() - 90;
  for r in
    select m.space_id, m.user_id from public.memberships m
      join public.profiles p on p.id = m.user_id
      left join public.onboarding o on o.space_id = m.space_id and o.user_id = m.user_id
     where m.status = 'active' and m.role = 'member' and p.deletion_requested_at is null
       and m.created_at <= v_now - interval '24 hours'
       and m.created_at >= v_now - interval '8 days'
       and o.completed_at is null
       and not exists (select 1 from private.onboarding_notices n
                        where n.space_id = m.space_id and n.user_id = m.user_id and n.kind = 'stuck')
  loop
    perform private.onboarding_notice_event(r.space_id, r.user_id, 'stuck');
    if exists (select 1 from private.onboarding_notices n where n.space_id = r.space_id and n.user_id = r.user_id and n.kind = 'stuck') then
      v_new := v_new + 1;
    end if;
  end loop;
  return v_new;
end;
$$;
revoke all on function private.onboarding_notice_hourly() from public, anon, authenticated, service_role;
select cron.schedule('wmt-onboarding-notices', '20 * * * *', 'select private.onboarding_notice_hourly();');

-- The last four digits of the member's WhatsApp number: the confirmed one, else the Join form's (matched by the account's
-- email), as Admin's member_whatsapp reads them, or null. Only four digits ever leave this function. Never the moved
-- numbers: nobody from the old app gets a notice, and only Admin, Members and Download my data read those (WHATSAPP-NUMBERS).
create function private.onboarding_notice_last4(p_space uuid, p_user uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_phone text;
begin
  select c.phone into v_phone from public.whatsapp_contacts c
   where c.user_id = p_user and c.verified_at is not null and c.stopped_at is null
   order by c.verified_at desc limit 1;
  if v_phone is null then
    select private.whatsapp_e164(r.whatsapp) into v_phone
      from public.website_registrations r join auth.users u on lower(u.email) = lower(r.email)
     where u.id = p_user and r.space_id = p_space and private.whatsapp_e164(r.whatsapp) is not null
     order by r.created_at desc limit 1;
  end if;
  v_phone := regexp_replace(coalesce(v_phone, ''), '[^0-9]', '', 'g');
  return case when length(v_phone) >= 4 then right(v_phone, 4) end;
end;
$$;
revoke all on function private.onboarding_notice_last4(uuid, uuid) from public, anon, authenticated, service_role;

-- The Worker's claim. Every column here is a line of the email; tests list them and fail if one is added.
create function public.claim_onboarding_notices(p_limit integer default 5)
returns table (id uuid, kind text, username text, member_id uuid, joined_at timestamptz, stage text, steps_left integer,
               whatsapp_last4 text, admin_path text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_now timestamptz := private.rules_now();
  v_day date := private.onboarding_notice_day();
  v_used integer;
  v_step smallint;
  v_done timestamptz;
  n record;
begin
  -- A claim never reported, on its last try: it has used its three.
  update private.onboarding_notices
     set status = 'failed', last_error = left(coalesce(last_error || ' · ', '') || 'no report', 300)
   where status = 'claimed' and tries >= 3 and claimed_at < v_now - interval '10 minutes';
  insert into private.onboarding_notice_days (day) values (v_day) on conflict (day) do nothing;
  select d.claimed into v_used from private.onboarding_notice_days d where d.day = v_day for update;
  for n in
    select x.* from private.onboarding_notices x
     where private.onboarding_notice_since(x.space_id) is not null
       and x.tries < 3 and x.next_try_at <= v_now
       and (x.status = 'waiting' or (x.status = 'claimed' and x.claimed_at < v_now - interval '10 minutes'))
     order by x.next_try_at, x.made_at
     limit greatest(1, least(coalesce(p_limit, 5), 10))
     for update skip locked
  loop
    exit when v_used >= 50;
    if not exists (select 1 from public.memberships m where m.space_id = n.space_id and m.user_id = n.user_id and m.status = 'active') then
      update private.onboarding_notices set status = 'failed', last_error = 'not an active member any more' where private.onboarding_notices.id = n.id;
      continue;
    end if;
    if exists (select 1 from public.profiles p where p.id = n.user_id and p.deletion_requested_at is not null) then
      update private.onboarding_notices set status = 'failed', last_error = 'deleting the account' where private.onboarding_notices.id = n.id;
      continue;
    end if;
    update private.onboarding_notices
       set status = 'claimed', claimed_at = v_now, tries = tries + 1
     where private.onboarding_notices.id = n.id;
    v_used := v_used + 1;
    select o.step, o.completed_at into v_step, v_done from public.onboarding o where o.space_id = n.space_id and o.user_id = n.user_id;
    id := n.id;
    kind := n.kind;
    username := coalesce((select p.first_name from public.profiles p where p.id = n.user_id), '');
    member_id := n.user_id;
    joined_at := (select m.created_at from public.memberships m where m.space_id = n.space_id and m.user_id = n.user_id);
    stage := case when v_done is not null then 'finished Welcome'
                  when v_step is null then 'Welcome not started'
                  else 'Welcome step ' || v_step || ' of 6' end;
    steps_left := case when v_done is not null then 0 else 6 - coalesce(v_step, 1) + 1 end;
    whatsapp_last4 := private.onboarding_notice_last4(n.space_id, n.user_id);
    admin_path := '/admin/members?member=' || n.user_id;
    return next;
  end loop;
  update private.onboarding_notice_days set claimed = v_used where day = v_day;
end;
$$;

-- 'sent', 'pretend' (the Worker's pretend transport: no key yet) or 'failed'. A third failure is the last.
create function public.report_onboarding_notice(p_id uuid, p_outcome text, p_error text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_now timestamptz := private.rules_now();
begin
  if p_outcome not in ('sent', 'pretend', 'failed') then raise exception 'bad outcome %', p_outcome using errcode = '22023'; end if;
  update private.onboarding_notices
     set status = case when p_outcome <> 'failed' then p_outcome when tries >= 3 then 'failed' else 'waiting' end,
         sent_at = case when p_outcome <> 'failed' then v_now end,
         next_try_at = case when p_outcome = 'failed' then v_now + case tries when 1 then interval '15 minutes' else interval '1 hour' end
                            else next_try_at end,
         last_error = case when p_outcome = 'failed' then left(coalesce(last_error || ' · ', '') || coalesce(left(p_error, 120), 'failed'), 300)
                           else last_error end
   where id = p_id and status = 'claimed';
end;
$$;

revoke execute on function public.claim_onboarding_notices(integer), public.report_onboarding_notice(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.claim_onboarding_notices(integer), public.report_onboarding_notice(uuid, text, text) to service_role;
