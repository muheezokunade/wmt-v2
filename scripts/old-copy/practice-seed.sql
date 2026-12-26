-- OLD-COPY practice: a small made-up database shaped like the old app's (Supabase roles, an auth.users with the columns
-- Supabase's has, the app's tables in public, a policy and a trigger). Made-up people only.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
create schema if not exists auth;
create table auth.users (id uuid primary key, email varchar(255), created_at timestamptz default now(), raw_user_meta_data jsonb);
insert into auth.users (id, email, raw_user_meta_data)
select gen_random_uuid(), 'qa-old-' || n || '@example.test', jsonb_build_object('name', 'Made-up ' || n) from generate_series(1, 300) n;

create table public.made_up_profiles (id uuid primary key references auth.users(id), first_name text not null, joined_on date not null);
insert into public.made_up_profiles select id, 'Made-up', date '2025-01-01' + (random() * 600)::int from auth.users;
create table public.made_up_posts (id bigint generated always as identity primary key, author uuid references public.made_up_profiles(id),
  body text, created_at timestamptz default now());
insert into public.made_up_posts (author, body) select p.id, 'A made-up post ' || g from public.made_up_profiles p, generate_series(1, 7) g;
create table public.made_up_ticks (author uuid, day date, done boolean, primary key (author, day));
insert into public.made_up_ticks select p.id, date '2026-11-01' + g, g % 3 > 0 from public.made_up_profiles p, generate_series(0, 49) g;
create table public.made_up_empty (id int primary key);
alter table public.made_up_posts enable row level security;
create policy "own posts" on public.made_up_posts for select to authenticated using (true);
create function public.made_up_touch() returns trigger language plpgsql as $f$ begin new.created_at := now(); return new; end $f$;
create trigger made_up_touch before insert on public.made_up_posts for each row execute function public.made_up_touch();
