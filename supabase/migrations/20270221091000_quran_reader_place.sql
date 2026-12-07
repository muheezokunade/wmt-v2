-- G-15c: a member's last place and private bookmarks, separate from logged reading.
-- quran_profiles already restricts SELECT to the member within a Quran-enabled Space.
alter table public.quran_profiles
  add column reader_page integer check (reader_page between 1 and 604),
  add column reader_ayah text check (reader_page is not null or reader_ayah is null),
  add column reader_bookmarks jsonb not null default '{}'::jsonb check (jsonb_typeof(reader_bookmarks) = 'object');

create function private.valid_quran_reader_ayah(p_ayah text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_ayah ~ '^([1-9]|[1-9][0-9]|10[0-9]|11[0-4]):([1-9]|[1-9][0-9]|1[0-9][0-9]|2[0-7][0-9]|28[0-6])$', false)
$$;
revoke execute on function private.valid_quran_reader_ayah(text) from public, anon, authenticated;

create function public.save_quran_reader_place(p_space uuid, p_page integer, p_ayah text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if p_page is null or p_page not between 1 and 604
     or (p_ayah is not null and not private.valid_quran_reader_ayah(p_ayah))
  then raise exception 'invalid_quran_reader_place' using errcode = '22023'; end if;

  insert into public.quran_profiles as p (space_id, user_id, reader_page, reader_ayah)
  values (p_space, u, p_page, p_ayah)
  on conflict (space_id, user_id) do update set reader_page = excluded.reader_page, reader_ayah = excluded.reader_ayah
  where (p.reader_page, p.reader_ayah) is distinct from (excluded.reader_page, excluded.reader_ayah);
end $$;

create function public.set_quran_reader_bookmark(p_space uuid, p_page integer, p_ayah text, p_saved boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if p_page is null or p_page not between 1 and 604 or not private.valid_quran_reader_ayah(p_ayah) or p_saved is null
  then raise exception 'invalid_quran_reader_bookmark' using errcode = '22023'; end if;

  if p_saved then
    insert into public.quran_profiles as p (space_id, user_id, reader_bookmarks)
    values (p_space, u, jsonb_build_object(p_ayah, p_page))
    on conflict (space_id, user_id) do update set reader_bookmarks = p.reader_bookmarks || excluded.reader_bookmarks;
  else
    update public.quran_profiles set reader_bookmarks = reader_bookmarks - p_ayah
    where space_id = p_space and user_id = u and reader_bookmarks ? p_ayah;
  end if;
end $$;

revoke execute on function public.save_quran_reader_place(uuid, integer, text),
  public.set_quran_reader_bookmark(uuid, integer, text, boolean) from public, anon;
grant execute on function public.save_quran_reader_place(uuid, integer, text),
  public.set_quran_reader_bookmark(uuid, integer, text, boolean) to authenticated;
