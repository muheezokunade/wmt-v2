-- G-06: certificates with a public code (07 C11, A4). Done when: a certificate verifies at
-- /verify/WMT-XXXX-XX.
--
-- A certificate is issued automatically for each belt reached (G-04; White excepted) and for the
-- 30-, 100- and 365-day streak milestones (G-03). More kinds (season, course, Qur'an, service)
-- come with their tasks through private.issue_certificate. Each has a code like WMT-7KQ4-X9
-- (no 0/O or 1/I to misread). Anyone can check a code with verify_certificate: it shows only the
-- member's first name, what it's for, the Space and the date. An admin can revoke one.

create table public.certificates (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null references public.spaces (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (kind in ('belt', 'streak', 'season', 'course', 'quran', 'service')),
  subject     text not null,                      -- e.g. 'yellow' or '30': one certificate per kind and subject
  title       text not null check (char_length(title) between 3 and 80),
  detail      text check (char_length(detail) <= 200),
  code        text not null unique check (code ~ '^WMT-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{2}$'),
  issued_at   timestamptz not null default now(),
  revoked_at  timestamptz,
  unique (space_id, user_id, kind, subject)
);
create index certificates_user_idx on public.certificates (user_id, issued_at desc);

alter table public.certificates enable row level security;
revoke all on public.certificates from public, anon, authenticated;
grant select on public.certificates to authenticated;
create policy certificates_select on public.certificates for select to authenticated
  using (user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));

create function private.certificate_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
begin
  loop
    v_code := 'WMT-' || (select string_agg(substr(v_alphabet, 1 + floor(random() * 32)::int, 1), '') from generate_series(1, 4))
           || '-' || (select string_agg(substr(v_alphabet, 1 + floor(random() * 32)::int, 1), '') from generate_series(1, 2));
    exit when not exists (select 1 from public.certificates where code = v_code);
  end loop;
  return v_code;
end;
$$;

-- Issues a certificate once per member, kind and subject.
create function private.issue_certificate(p_space uuid, p_user uuid, p_kind text, p_subject text, p_title text,
                                          p_detail text default null, p_at timestamptz default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.certificates (space_id, user_id, kind, subject, title, detail, code, issued_at)
  values (p_space, p_user, p_kind, p_subject, p_title, p_detail, private.certificate_code(), coalesce(p_at, private.rules_now()))
  on conflict (space_id, user_id, kind, subject) do nothing
  returning id into v_id;
  return v_id;
end;
$$;

-- A belt reached (not White).
create function private.belt_certificate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.rank > 0 then
    perform private.issue_certificate(new.space_id, new.user_id, 'belt', new.belt, initcap(new.belt) || ' belt',
      format('Reached with %s XP', to_char(new.xp_at, 'FM999,999,990')), new.reached_at);
  end if;
  return null;
end;
$$;
create trigger member_belts_certificate after insert on public.member_belts
  for each row execute function private.belt_certificate();

-- A 30-, 100- or 365-day streak (the milestone's XP award, G-03).
create function private.streak_certificate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_days text := substring(new.reason from '^streak_(30|100|365)$');
begin
  if v_days is not null and new.amount > 0 then
    perform private.issue_certificate(new.space_id, new.user_id, 'streak', v_days, v_days || ' days in a row',
      'Every day on track, ' || v_days || ' days running');
  end if;
  return null;
end;
$$;
create trigger xp_ledger_streak_certificate after insert on public.xp_ledger
  for each row execute function private.streak_certificate();

-- Anyone can check a code. Only what the certificate says: first name, title, Space, date.
create function public.verify_certificate(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('code', c.code, 'first_name', coalesce(p.first_name, 'A member'), 'title', c.title,
                            'detail', c.detail, 'space', s.name, 'issued_at', c.issued_at, 'valid', c.revoked_at is null)
    from public.certificates c
    join public.profiles p on p.id = c.user_id
    join public.spaces s on s.id = c.space_id
   where c.code = upper(btrim(p_code))
$$;

-- An admin can revoke one (it then shows as no longer valid).
create function public.revoke_certificate(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.certificates;
begin
  select * into c from public.certificates where id = p_id;
  if c.id is null or not private.has_role(c.space_id, '{owner,admin}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  update public.certificates set revoked_at = coalesce(revoked_at, now()) where id = p_id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (c.space_id, private.current_user_id(), 'certificate.revoked', 'certificates', c.id, jsonb_build_object('code', c.code));
end;
$$;

revoke execute on function private.certificate_code(), private.issue_certificate(uuid, uuid, text, text, text, text, timestamptz),
  private.belt_certificate(), private.streak_certificate() from public, anon, authenticated;
revoke execute on function public.verify_certificate(text), public.revoke_certificate(uuid) from public;
grant execute on function public.verify_certificate(text) to anon, authenticated;
grant execute on function public.revoke_certificate(uuid) to authenticated;

-- Belts already reached before today get their certificates (dated when they were reached).
select private.issue_certificate(b.space_id, b.user_id, 'belt', b.belt, initcap(b.belt) || ' belt',
         format('Reached with %s XP', to_char(b.xp_at, 'FM999,999,990')), b.reached_at)
  from public.member_belts b where b.rank > 0;
