-- G-14: public interest registration does not create an account or collect money.
create table public.website_registrations (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces(id),
  season text not null,
  first_name text not null,
  email text not null,
  whatsapp text not null,
  focus text[] not null,
  created_at timestamptz not null default now(),
  unique (space_id,season,email)
);
alter table public.website_registrations enable row level security;
revoke all on public.website_registrations from public,anon,authenticated;

create function public.register_website_season(p_season text,p_name text,p_email text,p_whatsapp text,p_focus text[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  wmt uuid;
  v_email text := lower(btrim(p_email));
  v_name text := btrim(p_name);
begin
  select id into wmt from public.spaces where slug = 'wmt' and status = 'active';
  if p_season is distinct from '2027' or wmt is null then
    raise exception 'season_unavailable' using errcode = '22023';
  end if;
  if v_name is null or length(v_name) not between 1 and 80
    or v_email is null or length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    or p_whatsapp is null or p_whatsapp !~ '^\+[1-9][0-9]{7,14}$'
    or coalesce(cardinality(p_focus),0) not between 1 and 10
    or array_ndims(p_focus) is distinct from 1
    or exists (select 1 from unnest(p_focus) v where v is null or v not in ('Pray on time','Qur’an','Fitness','Study','Career','Business','Finances','Family','Sleep','Character'))
    or (select count(distinct v) from unnest(p_focus) v) <> cardinality(p_focus)
  then raise exception 'invalid_registration' using errcode = '22023';
  end if;
  -- Public submitters get the same response whether or not an email has already registered.
  insert into public.website_registrations (space_id,season,first_name,email,whatsapp,focus)
  values (wmt,p_season,v_name,v_email,p_whatsapp,p_focus)
  on conflict (space_id,season,email) do nothing;
end $$;

revoke execute on function public.register_website_season(text,text,text,text,text[]) from public,anon;
-- This one write-only RPC is intentionally available without an account.
grant execute on function public.register_website_season(text,text,text,text,text[]) to anon,authenticated;
