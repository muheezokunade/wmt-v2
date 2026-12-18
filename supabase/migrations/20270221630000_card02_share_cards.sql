-- CARD-02 (#27, Muheez, 17 Dec): what the new share cards need. The cards themselves are drawn on the phone
-- (src/lib/shareCard.ts). Off for every Space until the platform flag `more_share_cards` is turned on.
--   * year_goals: up to five goals for a year, a title and a pillar each, from Goal-Setting Night. Only their
--     owner reads them. They are not scored and change nothing on Today.
--   * my_share_cards: one read for the signed-in member, of only what a card may show.
--       khatm   the day her own reading last passed page 604, for 14 days. Never offered as a pop-up.
--       family  last week, Monday to Sunday, when her Buddy Family averaged 80% or more. It counts and names only
--               members who agreed that their family sees their days, by the first word of their first name.
--               From Tuesday, once Sunday has closed. At least two of them, or it would be one member's result.
--       giving  confirmed missed-day donations in the Space this month, or last month until this month has enough.
--               One total, and only with at least three givers: with one, the total is that member's own amount.
--   * profiles.worship_cards_hidden: "Don't offer me worship share cards" (khatm and ayah cards).

-- One more allowed name on both flag tables, off, keeping whatever is already allowed (the same helper as G-05).
create or replace function private.allow_feature_flag(p_key text, p_reason text)
returns void
language plpgsql
set search_path = ''
as $$
declare v_keys text[]; v_list text;
begin
  if p_key !~ '^[a-z][a-z0-9_]{2,40}$' then raise exception 'bad flag name %', p_key; end if;
  select array_agg(m[1] order by m[1]) into v_keys
    from pg_catalog.pg_constraint c, regexp_matches(pg_catalog.pg_get_constraintdef(c.oid), '''([a-z0-9_]+)''', 'g') m
   where c.conname = 'platform_flags_key_check' and c.conrelid = 'public.platform_flags'::regclass;
  if v_keys is null then raise exception 'platform_flags_key_check was not found'; end if;
  if not p_key = any (v_keys) then v_keys := v_keys || p_key; end if;
  select string_agg(quote_literal(k), ', ' order by k) into v_list from unnest(v_keys) k;
  execute 'alter table public.platform_flags drop constraint platform_flags_key_check, add constraint platform_flags_key_check check (key in (' || v_list || '))';
  execute 'alter table public.feature_flags drop constraint feature_flags_key_check, add constraint feature_flags_key_check check (key in (' || v_list || '))';
  insert into public.platform_flags (key, enabled, reason) values (p_key, false, p_reason) on conflict (key) do nothing;
end;
$$;
revoke execute on function private.allow_feature_flag(text, text) from public, anon, authenticated, service_role;
select private.allow_feature_flag('more_share_cards', 'CARD-02: off until Muheez has seen the new share cards');

-- The member's own switch, on her own row (profiles RLS).
alter table public.profiles add column worship_cards_hidden boolean not null default false;
grant update (worship_cards_hidden) on public.profiles to authenticated;

create table public.year_goals (
  space_id   uuid not null,
  user_id    uuid not null,
  year       smallint not null check (year between 2026 and 2100),
  position   smallint not null check (position between 1 and 5),
  pillar     public.pillar not null,
  title      text not null check (title = btrim(title) and char_length(title) between 3 and 80),
  updated_at timestamptz not null default now(),
  primary key (space_id, user_id, year, position),
  foreign key (space_id, user_id) references public.memberships (space_id, user_id) on delete cascade
);
comment on table public.year_goals is 'CARD-02: up to five goals for a year, set at Goal-Setting Night. Only their owner reads them.';
alter table public.year_goals enable row level security;
revoke all on public.year_goals from public, anon, authenticated;
grant select on public.year_goals to authenticated;
grant all on public.year_goals to service_role;
create policy year_goals_select on public.year_goals for select to authenticated
  using (user_id = (select private.current_user_id()) and private.is_member(space_id));

-- Saves the year's whole list, in order: [{"title": "...", "pillar": "faith"}, ...]. An empty list clears it.
-- Last year, this year and next year only, on her own clock.
create function public.save_year_goals(p_space uuid, p_year integer, p_goals jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := private.current_user_id();
  v_now integer;
begin
  if u is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_a_member' using errcode = '42501'; end if;
  if not public.feature_enabled('more_share_cards', p_space) then raise exception 'year_goals_off' using errcode = '42501'; end if;
  v_now := extract(year from private.member_date(p_space, u))::integer;
  if p_year is null or p_year not between v_now - 1 and v_now + 1 then raise exception 'invalid_year' using errcode = '22023'; end if;
  if p_goals is null or jsonb_typeof(p_goals) <> 'array' or jsonb_array_length(p_goals) > 5 then
    raise exception 'invalid_goals' using errcode = '22023';
  end if;
  if exists (select from jsonb_array_elements(p_goals) g
              where jsonb_typeof(g) <> 'object'
                 or char_length(btrim(coalesce(g ->> 'title', ''))) not between 3 and 80
                 or coalesce(g ->> 'pillar', '') not in ('faith', 'health', 'learning', 'work')) then
    raise exception 'invalid_goals' using errcode = '22023';
  end if;
  -- One save at a time for this member, so two devices can't mix their lists.
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  delete from public.year_goals where space_id = p_space and user_id = u and year = p_year;
  insert into public.year_goals (space_id, user_id, year, position, pillar, title)
  select p_space, u, p_year, n, (g ->> 'pillar')::public.pillar, btrim(g ->> 'title')
    from jsonb_array_elements(p_goals) with ordinality as list (g, n);
end;
$$;

create function public.my_share_cards(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  u uuid := private.current_user_id();
  v_settings public.space_settings%rowtype;
  v_hidden boolean;
  v_today date;
  v_khatm jsonb;
  v_sunday date;
  v_family uuid;
  v_family_card jsonb;
  v_month date;
  v_giving jsonb;
begin
  if u is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_a_member' using errcode = '42501'; end if;
  v_hidden := coalesce((select worship_cards_hidden from public.profiles where id = u), false);
  if not public.feature_enabled('more_share_cards', p_space) then
    return jsonb_build_object('on', false, 'worship_hidden', v_hidden);
  end if;
  select * into v_settings from public.space_settings where space_id = p_space;
  v_today := private.member_date(p_space, u);

  -- Page 604 is passed when the running count crosses a multiple of 604; correcting a day moves it, as it should.
  if not v_hidden and private.can_use_quran(p_space) then
    with days as (
      select d.day, d.pages, st.start,
             st.start - 1 + sum(d.pages) over (order by d.day) as read_to
        from public.quran_reading_days d,
             (select coalesce((select start_page from public.quran_profiles where space_id = p_space and user_id = u), 1) as start) st
       where d.space_id = p_space and d.user_id = u and d.day <= v_today and d.pages > 0
    ), done as (
      select day, read_to / 604 as khatm, start from days where read_to / 604 > (read_to - pages) / 604 order by day desc limit 1
    )
    select jsonb_build_object('finished_on', done.day,
             -- How long it took, only when her log has the whole of it: not when she began part-way through.
             'days', case when done.khatm > 1 or done.start = 1 then
                       done.day - (select min(d.day) from days d where d.read_to > (done.khatm - 1) * 604) + 1 end)
      into v_khatm from done where done.day >= v_today - 13;
  end if;

  v_family := private.current_family(u, p_space);
  v_sunday := v_today - extract(isodow from v_today)::integer;
  if v_family is not null and v_today - v_sunday >= 2 then
    with people as (
      select fm.user_id, split_part(btrim(p.first_name), ' ', 1) as name
        from public.buddy_family_members fm
        join public.profiles p on p.id = fm.user_id
        join public.memberships m on m.space_id = p_space and m.user_id = fm.user_id
       where fm.family_id = v_family and fm.joined_on <= v_sunday and (fm.left_on is null or fm.left_on > v_today)
         and m.status = 'active' and m.family_visibility_at is not null
    ), counted as (
      select p.user_id, p.name, r.pct
        from people p
        join public.day_results r on r.space_id = p_space and r.user_id = p.user_id
       where r.day between v_sunday - 6 and v_sunday and r.status in ('perfect', 'met', 'missed')
    )
    select jsonb_build_object('name', f.name, 'from', v_sunday - 6, 'to', v_sunday, 'target', 80,
             'pct', t.pct, 'people', t.people,
             'names', (select jsonb_agg(n.name order by n.user_id <> u, n.name)
                         from (select distinct user_id, name from counted where name <> '') n))
      into v_family_card
      from public.buddy_families f,
           (select floor(avg(pct))::integer as pct, count(distinct user_id)::integer as people from counted) t
     where f.id = v_family and t.people >= 2 and t.pct >= 80;
  end if;

  if coalesce(v_settings.module_money, false) then
    v_month := date_trunc('month', (private.rules_now() at time zone v_settings.default_time_zone)::timestamp)::date;
    select jsonb_build_object('month', g.month, 'total_kobo', g.total::text, 'givers', g.givers) into v_giving
      from (select date_trunc('month', coalesce(i.submitted_at, i.confirmed_at) at time zone v_settings.default_time_zone)::date as month,
                   sum(i.amount_kobo) as total, count(distinct i.owner_id) as givers
              from public.miss_items i
             where i.space_id = p_space and i.kind = 'donation' and i.status = 'confirmed'
               and coalesce(i.submitted_at, i.confirmed_at) >= ((v_month - interval '1 month') at time zone v_settings.default_time_zone)
             group by 1) g
     where g.givers >= 3 and g.month <= v_month
     order by g.month desc
     limit 1;
  end if;

  return jsonb_build_object('on', true, 'worship_hidden', v_hidden,
    'khatm', v_khatm,
    'family', v_family_card, 'giving', v_giving);
end;
$$;

revoke execute on function public.save_year_goals(uuid, integer, jsonb), public.my_share_cards(uuid) from public, anon;
grant execute on function public.save_year_goals(uuid, integer, jsonb), public.my_share_cards(uuid) to authenticated;

-- Download my data: her year goals too. One line added to the function as it stands when this runs.
do $$
declare
  v_old text := pg_get_functiondef('public.export_my_data()'::regprocedure);
  v_new text := replace(v_old, '(''problem_reports'',', '(''year_goals'',            ''user_id = $1''),           -- CARD-02: goals for the year' || chr(10) || '      (''problem_reports'',');
begin
  if v_new = v_old then raise exception 'export_my_data has changed: add year_goals to it by hand'; end if;
  execute v_new;
end $$;
