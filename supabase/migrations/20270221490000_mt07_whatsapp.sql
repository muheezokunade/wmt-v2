-- MT-07 (#27, 17 Dec): reminders on WhatsApp, as data and rules only. There is no WhatsApp account and nothing sends.
--   * Off everywhere: platform_flags.whatsapp_messages. While it's off nobody can opt in and nothing is queued or claimed.
--   * Nobody gets a message without asking for it. She gives her number, we send a code to it, and only once she has
--     typed the code in are reminders sent there. So a mistyped number gets one code and never a reminder.
--   * Stop is always allowed, also while the flag is off: in the app, or by replying STOP (whatsapp_stop).
--   * Only deadline and last-call reminders go there. Each is the push she gets anyway, so nothing new is said.
--   * The number is hers: she reads it, it is in "Download my data", and it goes when her account does. Admins can't see it.

-- One more allowed name, keeping every name already there (the same way as private.allow_feature_flag in G-05).
do $$
declare v_keys text;
begin
  select string_agg(distinct quote_literal(m[1]), ', ') into v_keys
    from pg_catalog.pg_constraint c, regexp_matches(pg_catalog.pg_get_constraintdef(c.oid), '''([a-z0-9_]+)''', 'g') m
   where c.conname = 'platform_flags_key_check' and c.conrelid = 'public.platform_flags'::regclass;
  if v_keys is null then raise exception 'platform_flags_key_check was not found'; end if;
  if position('''whatsapp_messages''' in v_keys) = 0 then
    execute 'alter table public.platform_flags drop constraint platform_flags_key_check, add constraint platform_flags_key_check check (key in (' || v_keys || ', ''whatsapp_messages''))';
  end if;
end $$;
insert into public.platform_flags (key, enabled, reason)
values ('whatsapp_messages', false, 'MT-07: off until WMT has a WhatsApp Business account and approved templates')
on conflict (key) do nothing;

create function private.whatsapp_on()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from public.platform_flags where key = 'whatsapp_messages' and enabled) $$;

-- What we may say. WhatsApp approves each template by name; the words here must be the approved ones.
create table public.whatsapp_templates (
  key      text primary key check (key ~ '^[a-z][a-z0-9_]{1,60}$'),
  language text not null default 'en',
  body     text not null check (char_length(body) between 1 and 1024),
  fields   smallint not null check (fields between 0 and 5),
  approved boolean not null default false
);
insert into public.whatsapp_templates (key, body, fields) values
  ('verify_number', '{{1}} is your WMT code. If you didn''t ask for it, ignore this message.', 1),
  ('reminder', 'As salaamu alaykum. {{1}}: {{2}} Open WMT: {{3}} Reply STOP to stop these.', 3);

create table public.whatsapp_contacts (
  user_id     uuid primary key references public.profiles (id) on delete cascade,
  phone       text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  asked_at    timestamptz not null default now(),    -- when she ticked the box and gave the number
  verified_at timestamptz,
  stopped_at  timestamptz
);
create unique index whatsapp_contacts_one_owner on public.whatsapp_contacts (phone) where verified_at is not null and stopped_at is null;

create table private.whatsapp_codes (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  code_hash  text not null,
  expires_at timestamptz not null,
  tries      smallint not null default 0
);

create table public.whatsapp_messages (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  notification_id uuid unique references public.notifications (id) on delete cascade,   -- null: a code
  template        text not null references public.whatsapp_templates (key),
  fields          text[] not null default '{}',          -- emptied once it's sent or given up on
  status          text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'skipped')),
  send_after      timestamptz not null default now(),
  expires_at      timestamptz not null,
  tries           smallint not null default 0,
  claimed_at      timestamptz,
  provider_id     text,
  error           text check (char_length(error) <= 200),
  created_at      timestamptz not null default now()
);
create index whatsapp_messages_due_idx on public.whatsapp_messages (send_after) where status in ('queued', 'sending');
create index whatsapp_messages_user_idx on public.whatsapp_messages (user_id, created_at desc);

alter table public.whatsapp_templates enable row level security;
alter table public.whatsapp_contacts enable row level security;
alter table private.whatsapp_codes enable row level security;
alter table public.whatsapp_messages enable row level security;
revoke all on public.whatsapp_templates, public.whatsapp_contacts, public.whatsapp_messages, private.whatsapp_codes from public, anon, authenticated;
grant select on public.whatsapp_contacts to authenticated;
create policy whatsapp_contacts_select on public.whatsapp_contacts for select to authenticated
  using (user_id = (select private.current_user_id()));
grant select, insert, update, delete on public.whatsapp_templates, public.whatsapp_contacts, public.whatsapp_messages to service_role;

insert into private.rate_limit_rules (name, max_hits, period_seconds, note) values
  ('whatsapp_code_member', 3, 3600, 'WhatsApp codes a member can ask for in an hour'),
  ('whatsapp_code_phone', 3, 86400, 'WhatsApp codes one number can be sent in a day, whoever asks')
on conflict (name) do nothing;

-- Settings: whether to show the choice at all, and where she is with it.
create function public.my_whatsapp()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('open', private.whatsapp_on(), 'phone', c.phone,
    'status', case when c.user_id is null or c.stopped_at is not null then 'off' when c.verified_at is null then 'waiting' else 'on' end)
    from (select private.current_user_id() as id) me left join public.whatsapp_contacts c on c.user_id = me.id
   where me.id is not null
$$;

create function public.whatsapp_start(p_phone text, p_agree boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[\s().-]', '', 'g');
  v_code text;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.whatsapp_on() then raise exception 'not_open' using errcode = 'P0001'; end if;
  if p_agree is not true then raise exception 'not_agreed' using errcode = 'P0001'; end if;
  if v_phone ~ '^00' then v_phone := '+' || substr(v_phone, 3); end if;
  if v_phone ~ '^0[789][01][0-9]{8}$' then v_phone := '+234' || substr(v_phone, 2); end if;   -- 0803… as Nigerians write it
  if v_phone !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'bad_phone' using errcode = 'P0001'; end if;
  perform private.rate_limit_hit('whatsapp_code_member', v_user::text);
  perform private.rate_limit_hit('whatsapp_code_phone', v_phone);

  insert into public.whatsapp_contacts (user_id, phone) values (v_user, v_phone)
  on conflict (user_id) do update set phone = excluded.phone, asked_at = now(), verified_at = null, stopped_at = null;
  -- Whatever was waiting was for the number before, or an older code.
  update public.whatsapp_messages set status = 'skipped', fields = '{}' where user_id = v_user and status = 'queued';
  -- Six digits from 4 random bytes; the remainder's bias over 2^32 is far too small to help a guess.
  v_code := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint & 4294967295) % 1000000)::text, 6, '0');
  insert into private.whatsapp_codes (user_id, code_hash, expires_at)
  values (v_user, encode(extensions.digest(v_user::text || ':' || v_code, 'sha256'), 'hex'), private.rules_now() + interval '10 minutes')
  on conflict (user_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at, tries = 0;
  insert into public.whatsapp_messages (user_id, template, fields, send_after, expires_at)
  values (v_user, 'verify_number', array[v_code], private.rules_now(), private.rules_now() + interval '10 minutes');
end;
$$;

-- False when the code is wrong, old or tried too often, without saying which. Returned, not raised, so the try counts.
create function public.whatsapp_confirm(p_code text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_row private.whatsapp_codes;
  v_phone text;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.whatsapp_on() then raise exception 'not_open' using errcode = 'P0001'; end if;
  update private.whatsapp_codes set tries = tries + 1 where user_id = v_user returning * into v_row;
  if v_row.user_id is null or v_row.tries > 5 or v_row.expires_at <= private.rules_now()
     or v_row.code_hash <> encode(extensions.digest(v_user::text || ':' || btrim(coalesce(p_code, '')), 'sha256'), 'hex') then
    return false;
  end if;
  delete from private.whatsapp_codes where user_id = v_user;
  select phone into v_phone from public.whatsapp_contacts where user_id = v_user and stopped_at is null for update;
  if v_phone is null then return false; end if;
  -- She has the phone in her hand, so the number is hers now, whoever had it before.
  update public.whatsapp_contacts set stopped_at = now() where phone = v_phone and user_id <> v_user and verified_at is not null and stopped_at is null;
  update public.whatsapp_contacts set verified_at = now() where user_id = v_user;
  return true;
end;
$$;

-- Off means gone: her number isn't kept, and anything waiting isn't sent. Never refused.
create function public.whatsapp_turn_off()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  update public.whatsapp_messages set status = 'skipped', fields = '{}' where user_id = v_user and status = 'queued';
  delete from private.whatsapp_codes where user_id = v_user;
  delete from public.whatsapp_contacts where user_id = v_user;
end;
$$;

-- A reminder for push is also one for WhatsApp, if she asked for that. It keeps the push's quiet hours (send_after).
create function private.queue_whatsapp()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind in ('deadline', 'last_call') and private.whatsapp_on()
     and exists (select 1 from public.whatsapp_contacts c where c.user_id = new.user_id and c.verified_at is not null and c.stopped_at is null) then
    insert into public.whatsapp_messages (user_id, notification_id, template, fields, send_after, expires_at)
    values (new.user_id, new.id, 'reminder', array[new.title, new.body, 'https://app.wemovetomorrow.com' || new.url], new.send_after, new.send_after + interval '3 hours')
    on conflict (notification_id) do nothing;
  end if;
  return new;
end;
$$;
create trigger notifications_queue_whatsapp after insert on public.notifications
  for each row execute function private.queue_whatsapp();

-- For the sender. The number is looked up here, at the last moment, so a stop always wins.
create function public.claim_whatsapp(p_limit integer default 20)
returns table (id uuid, phone text, template text, language text, fields text[])
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.whatsapp_on() then return; end if;
  -- Too late to help, tried enough, or she has stopped (or has no number any more).
  update public.whatsapp_messages m set status = case when m.tries >= 3 then 'failed' else 'skipped' end, fields = '{}'
   where m.status in ('queued', 'sending') and (m.status = 'queued' or m.claimed_at < private.rules_now() - interval '10 minutes')
     and (m.expires_at <= private.rules_now() or m.tries >= 3
       or not exists (select 1 from public.whatsapp_contacts c where c.user_id = m.user_id and c.stopped_at is null and (m.notification_id is null or c.verified_at is not null)));
  return query
  with due as (
    select m.id from public.whatsapp_messages m join public.whatsapp_templates t on t.key = m.template
     where t.approved and m.send_after <= private.rules_now()
       and (m.status = 'queued' or (m.status = 'sending' and m.claimed_at < private.rules_now() - interval '10 minutes'))
     order by m.notification_id is not null, m.send_after
     limit greatest(1, least(coalesce(p_limit, 20), 40))
     for update of m skip locked
  ), taken as (
    update public.whatsapp_messages m set status = 'sending', claimed_at = private.rules_now(), tries = m.tries + 1
      from due where m.id = due.id returning m.*
  )
  select k.id, c.phone, k.template, t.language, k.fields from taken k
    join public.whatsapp_contacts c on c.user_id = k.user_id join public.whatsapp_templates t on t.key = k.template;
end;
$$;

-- p_reports: [{id, outcome: sent | retry | failed | no_account, provider_id, error}]
create function public.report_whatsapp(p_reports jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare r record; v_user uuid;
begin
  for r in select * from jsonb_to_recordset(coalesce(p_reports, '[]')) as x(id uuid, outcome text, provider_id text, error text) loop
    update public.whatsapp_messages set
        status = case r.outcome when 'sent' then 'sent' when 'retry' then 'queued' else 'failed' end,
        fields = case when r.outcome = 'retry' then fields else '{}' end,
        send_after = case when r.outcome = 'retry' then private.rules_now() + interval '5 minutes' else send_after end,
        provider_id = r.provider_id, error = left(r.error, 200)
     where id = r.id and status = 'sending' returning user_id into v_user;
    -- The number isn't on WhatsApp: don't keep trying it.
    if found and r.outcome = 'no_account' then
      update public.whatsapp_contacts set stopped_at = now() where user_id = v_user and stopped_at is null;
    end if;
  end loop;
end;
$$;

-- She replied STOP. Works while the flag is off too.
create function public.whatsapp_stop(p_phone text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare n integer;
begin
  with stopped as (
    update public.whatsapp_contacts set stopped_at = now() where phone = p_phone and stopped_at is null returning user_id
  ), dropped as (
    update public.whatsapp_messages m set status = 'skipped', fields = '{}' from stopped where m.user_id = stopped.user_id and m.status = 'queued'
  ) select count(*) into n from stopped;
  return n;
end;
$$;

revoke execute on function private.whatsapp_on(), private.queue_whatsapp() from public, anon, authenticated;
revoke execute on function public.my_whatsapp(), public.whatsapp_start(text, boolean), public.whatsapp_confirm(text), public.whatsapp_turn_off() from public, anon;
grant execute on function public.my_whatsapp(), public.whatsapp_start(text, boolean), public.whatsapp_confirm(text), public.whatsapp_turn_off() to authenticated;
revoke execute on function public.claim_whatsapp(integer), public.report_whatsapp(jsonb), public.whatsapp_stop(text) from public, anon, authenticated;
grant execute on function public.claim_whatsapp(integer), public.report_whatsapp(jsonb), public.whatsapp_stop(text) to service_role;

-- "Download my data" gets her number. Not the message log: a code waiting to be sent is in it, and reading it there would
-- prove a number that isn't hers. The reminders themselves are in the export already, as notifications.
-- One line is added to whichever version is there now, so a change to the export made before this one is kept.
do $$
declare v_def text := pg_catalog.pg_get_functiondef('public.export_my_data()'::regprocedure); v_new text;
begin
  v_new := replace(v_def, '(''notifications'',         ''user_id = $1''),',
    '(''notifications'',         ''user_id = $1''),' || chr(10) || '      (''whatsapp_contacts'',     ''user_id = $1''),');
  if v_new = v_def then raise exception 'export_my_data has changed: add whatsapp_contacts by hand'; end if;
  execute v_new;
end $$;
