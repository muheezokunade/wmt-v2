-- G-16: preferences and saved ayah references. Source texts are fetched for display only.
alter table public.quran_profiles
  add column translation_language text not null default 'en' check (translation_language in ('en', 'yo', 'ha', 'ar'));

create table public.quran_revision_ayahs (
  space_id uuid not null,
  user_id uuid not null,
  ayah_key text not null check (ayah_key ~ '^[1-9][0-9]{0,2}:[1-9][0-9]{0,2}$'),
  page integer not null check (page between 1 and 604),
  created_at timestamptz not null default now(),
  primary key (space_id, user_id, ayah_key),
  foreign key (space_id, user_id) references public.memberships (space_id, user_id) on delete cascade
);

alter table public.quran_revision_ayahs enable row level security;
revoke all on public.quran_revision_ayahs from public, anon, authenticated;
grant select on public.quran_revision_ayahs to authenticated;
create policy own_quran_revision_ayahs on public.quran_revision_ayahs for select to authenticated
  using ((select private.current_user_id()) = user_id and private.can_use_quran(space_id));

create function public.set_quran_translation_language(p_space uuid, p_language text)
returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if p_language is null or p_language not in ('en', 'yo', 'ha', 'ar') then
    raise exception 'invalid_quran_language' using errcode = '22023';
  end if;
  insert into public.quran_profiles (space_id, user_id, translation_language) values (p_space, u, p_language)
  on conflict (space_id, user_id) do update set translation_language = excluded.translation_language;
end $$;

create function public.save_quran_revision_ayah(p_space uuid, p_ayah text, p_page integer)
returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if p_ayah is null or p_ayah !~ '^[1-9][0-9]{0,2}:[1-9][0-9]{0,2}$' or p_page is null or p_page not between 1 and 604 then
    raise exception 'invalid_quran_ayah' using errcode = '22023';
  end if;
  if split_part(p_ayah, ':', 1)::integer > 114 or split_part(p_ayah, ':', 2)::integer > 286 then
    raise exception 'invalid_quran_ayah' using errcode = '22023';
  end if;
  insert into public.quran_revision_ayahs (space_id, user_id, ayah_key, page) values (p_space, u, p_ayah, p_page)
  on conflict (space_id, user_id, ayah_key) do nothing;
end $$;

revoke execute on function public.set_quran_translation_language(uuid, text),
  public.save_quran_revision_ayah(uuid, text, integer) from public, anon;
grant execute on function public.set_quran_translation_language(uuid, text),
  public.save_quran_revision_ayah(uuid, text, integer) to authenticated;

-- Include the member’s own revision references in the data download.
create or replace function public.export_my_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_out jsonb := jsonb_build_object('exported_at', now(), 'account_id', v_user);
  v_rows jsonb;
  v_item record;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  -- (table, the condition that makes a row the member's own)
  for v_item in
    select * from (values
      ('profiles',             'id = $1'),
      ('memberships',          'user_id = $1'),
      ('goals',                'owner_id = $1'),
      ('tasks',                'owner_id = $1'),
      ('buddy_family_members', 'user_id = $1'),
      ('buddy_pairs',          'member_a = $1 or member_b = $1'),
      ('files',                'owner_id = $1'),
      ('billing_customers',    'user_id = $1'),
      ('subscriptions',        'user_id = $1'),
      ('invoices',             'user_id = $1'),
      ('payments',             'user_id = $1'),
      ('money_entries',        'user_id = $1'),
      ('money_months',         'user_id = $1'),
      ('money_budget_items',   'user_id = $1'),
      ('money_goals',          'user_id = $1'),
      ('money_legacy_rows',    'user_id = $1'),
      ('journal_entries'      , 'user_id = $1'),
      ('learn_courses'        , 'user_id = $1'),
      ('learn_schedules'      , 'user_id = $1'),
      ('learn_lessons'        , 'user_id = $1'),
      ('learn_study_days'     , 'user_id = $1'),
      ('learn_breaks'         , 'user_id = $1'),
      ('learn_milestones'     , 'user_id = $1'),
      ('quran_profiles'       , 'user_id = $1'),
      ('quran_reading_days'   , 'user_id = $1'),
      ('quran_hifdh_logs'     , 'user_id = $1'),
      ('quran_revision_ayahs' , 'user_id = $1')
    ) as t(tbl, own)
  loop
    continue when to_regclass('public.' || v_item.tbl) is null;   -- not built yet
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where %s', v_item.tbl, v_item.own)
      into v_rows using v_user;
    v_out := v_out || jsonb_build_object(v_item.tbl, v_rows);
  end loop;
  -- Saved cards (payment_methods) are left out: their authorization codes are never exported.
  return v_out;
end;
$$;

revoke execute on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;
