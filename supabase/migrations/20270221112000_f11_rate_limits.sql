-- F-11 (#264): rate limits in the database, with the limits kept in a config table.
--
-- private.rate_limit_rules holds every limit (how many, per how many seconds), so a limit can be
-- changed with one update and no code. A refused call raises SQLSTATE PT429, which PostgREST
-- answers as HTTP 429.
--
--   file_upload_member     uploads per member (R2 storage costs money)
--   checkout_start_member  new pending payments per member (each one starts a Paystack checkout)
--   certificate_check_ip   certificate checks per caller address (codes are short enough to walk)
--   certificate_check_all  certificate checks from everyone together, so changing address doesn't help
--
-- Uploads and checkout starts are counted from the rows themselves, with triggers, so a later
-- redefinition of the payment functions can't drop the limit. Certificate checks find nothing most
-- of the time, so they are counted in private.rate_limit_hits.

create table private.rate_limit_rules (
  name            text primary key,
  max_hits        integer not null check (max_hits > 0),
  period_seconds  integer not null check (period_seconds between 1 and 86400),
  note            text not null
);
insert into private.rate_limit_rules (name, max_hits, period_seconds, note) values
  ('file_upload_member', 30, 3600, 'Files a member can upload in an hour'),
  ('checkout_start_member', 10, 3600, 'Payments a member can start in an hour'),
  ('certificate_check_ip', 20, 60, 'Certificate checks from one address in a minute'),
  ('certificate_check_all', 600, 60, 'Certificate checks from everyone in a minute');

create table private.rate_limit_hits (
  rule          text not null references private.rate_limit_rules (name) on delete cascade,
  key           text not null,
  window_start  timestamptz not null,
  hits          integer not null default 0,
  primary key (rule, key, window_start)
);
create index rate_limit_hits_window_idx on private.rate_limit_hits (window_start);

revoke all on private.rate_limit_rules, private.rate_limit_hits from public, anon, authenticated;

-- The caller's address as PostgREST passes it (Cloudflare's header first). Only a limiter key.
create function private.client_address() returns text
language sql stable set search_path = '' as $$
  select coalesce(nullif(btrim(h ->> 'cf-connecting-ip'), ''),
                  nullif(btrim(split_part(h ->> 'x-forwarded-for', ',', 1)), ''),
                  nullif(btrim(h ->> 'x-real-ip'), ''),
                  'unknown')
    from (select coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json as h) x
$$;

create function private.rate_limit_refuse(p_rule text, p_period integer) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception 'slow_down' using errcode = 'PT429', detail = p_rule,
    hint = format('Try again in %s seconds', p_period);
end $$;

-- Count one hit for (rule, key) in the current window; refuse past the rule's limit.
create function private.rate_limit_hit(p_rule text, p_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_rule private.rate_limit_rules;
  v_window timestamptz;
  v_hits integer;
begin
  select * into v_rule from private.rate_limit_rules where name = p_rule;
  if not found then return; end if;
  v_window := to_timestamp(floor(extract(epoch from now()) / v_rule.period_seconds) * v_rule.period_seconds);
  insert into private.rate_limit_hits as h (rule, key, window_start, hits) values (p_rule, p_key, v_window, 1)
  on conflict (rule, key, window_start) do update set hits = h.hits + 1
  returning hits into v_hits;
  if v_hits > v_rule.max_hits then perform private.rate_limit_refuse(p_rule, v_rule.period_seconds); end if;
  -- Old windows are only counters; clear a few each time so the table stays small.
  delete from private.rate_limit_hits
   where ctid in (select ctid from private.rate_limit_hits where window_start < now() - interval '1 day' limit 50);
end $$;

-- Refuse when p_count rows already exist inside the rule's period.
create function private.rate_limit_rows(p_rule text, p_count bigint) returns void
language plpgsql set search_path = '' as $$
declare
  v_rule private.rate_limit_rules;
begin
  select * into v_rule from private.rate_limit_rules where name = p_rule;
  if found and p_count >= v_rule.max_hits then perform private.rate_limit_refuse(p_rule, v_rule.period_seconds); end if;
end $$;

create function private.rate_limit_period(p_rule text) returns interval
language sql stable set search_path = '' as $$
  select make_interval(secs => coalesce((select period_seconds from private.rate_limit_rules where name = p_rule), 0))
$$;

-- Uploads, per member --------------------------------------------------------------------------
create function private.files_rate_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.rate_limit_rows('file_upload_member',
    (select count(*) from public.files f
      where f.owner_id = new.owner_id and f.created_at > now() - private.rate_limit_period('file_upload_member')));
  return new;
end $$;
create trigger files_rate_limit before insert on public.files
  for each row execute function private.files_rate_limit();

-- Checkout starts, per member ------------------------------------------------------------------
create function private.payments_rate_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'pending' then
    perform private.rate_limit_rows('checkout_start_member',
      (select count(*) from public.payments p
        where p.user_id = new.user_id and p.status = 'pending'
          and p.created_at > now() - private.rate_limit_period('checkout_start_member')));
  end if;
  return new;
end $$;
create trigger payments_rate_limit before insert on public.payments
  for each row execute function private.payments_rate_limit();

-- Certificate checks, per address and for everyone ---------------------------------------------
-- Volatile now, because it counts: PostgREST runs stable functions read-only.
create or replace function public.verify_certificate(p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.rate_limit_hit('certificate_check_all', 'all');
  perform private.rate_limit_hit('certificate_check_ip', coalesce(private.current_user_id()::text, private.client_address()));
  return (
    select jsonb_build_object('code', c.code, 'first_name', coalesce(p.first_name, 'A member'), 'title', c.title,
                              'detail', c.detail, 'space', s.name, 'issued_at', c.issued_at, 'valid', c.revoked_at is null)
      from public.certificates c
      join public.profiles p on p.id = c.user_id
      join public.spaces s on s.id = c.space_id
     where c.code = upper(btrim(p_code)));
end;
$$;

-- Only the functions above call these; members reach them through RLS-checked writes, never directly.
revoke execute on function private.client_address(), private.rate_limit_refuse(text, integer),
  private.rate_limit_hit(text, text), private.rate_limit_rows(text, bigint), private.rate_limit_period(text),
  private.files_rate_limit(), private.payments_rate_limit() from public, anon, authenticated;
