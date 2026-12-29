-- MEMORISE-PLACES (Reviewer, #830 29 Dec 00:12 "c792" and 01:55; docs/design/goal-simulator/quran-assessment.md §3.1–3.2).
-- A memorised portion can carry where it is: its first and last ayah, beside the text it has now. Nothing else changes:
--   * Adds only. Two nullable columns, a reference of the 114 surahs (ayah numbers only, no text), one new function.
--     Old entries stay exactly as they are; log_quran_hifdh and my_quran_progress are untouched.
--   * Nothing is filled in silently. A place is set only by the member, on their own entry, through
--     set_quran_hifdh_place; the app suggests one from the portion's text and saves it only on their tap.
--   * One portion, one place, on the original entry (revises is null). Revisions point at it, so they share it.
--     The member can change or clear it any time: it's their own record.
--   * Switched off: private.rule_dates 'memorise_places' sits far ahead until the night it goes live (not before
--     11 January, and only with Muheez's yes). While it is off, set_quran_hifdh_place refuses.
--   * Download my data carries both columns already: it exports whole rows (to_jsonb), and a test checks that.
-- Undo: scripts/oneoff/2027-01-memorise-places-undo.sql.

-- 1. Where the portion is, as "surah:ayah". Both or neither.
alter table public.quran_hifdh_logs
  add column first_ayah text check (first_ayah ~ '^[1-9][0-9]{0,2}:[1-9][0-9]{0,2}$'),
  add column last_ayah text check (last_ayah ~ '^[1-9][0-9]{0,2}:[1-9][0-9]{0,2}$'),
  add constraint quran_hifdh_place_both check ((first_ayah is null) = (last_ayah is null));

-- 2. The 114 surahs: the number of each one's first ayah in the Mushaf (1 to 6236), from the app's own
--    src/lib/quranFocusMetadata.ts (a unit test prints it again and compares). Numbers only, no text.
create table private.hifdh_surahs (
  surah smallint primary key check (surah between 1 and 114),
  first_n smallint not null unique check (first_n between 1 and 6236),
  ayat smallint not null check (ayat >= 1)
);
revoke all on private.hifdh_surahs from public, anon, authenticated;
insert into private.hifdh_surahs (surah, first_n, ayat)
select s, f[s], coalesce(f[s + 1], 6237) - f[s]
  from (select array[1,8,294,494,670,790,955,1161,1236,1365,1474,1597,1708,1751,1803,1902,2030,2141,2251,2349,2484,2596,2674,2792,2856,2933,3160,3253,3341,3410,3470,3504,3534,3607,3661,3706,3789,3971,4059,4134,4219,4273,4326,4415,4474,4511,4546,4584,4613,4631,4676,4736,4785,4847,4902,4980,5076,5105,5127,5151,5164,5178,5189,5200,5218,5230,5242,5272,5324,5376,5420,5448,5476,5496,5552,5592,5623,5673,5713,5759,5801,5830,5849,5885,5910,5932,5949,5968,5994,6024,6044,6059,6080,6091,6099,6107,6126,6131,6139,6147,6158,6169,6177,6180,6189,6194,6198,6205,6208,6214,6217,6222,6226,6231]::int[] as f) a, generate_series(1, 114) s;

-- An ayah's number in the Mushaf (1 to 6236), or null when there's no such ayah.
create function private.hifdh_ayah_n(p_key text)
returns integer language sql stable set search_path = '' as $$
  select h.first_n + split_part(p_key, ':', 2)::integer - 1
    from private.hifdh_surahs h
   where p_key ~ '^[1-9][0-9]{0,2}:[1-9][0-9]{0,2}$'
     and h.surah = split_part(p_key, ':', 1)::integer
     and split_part(p_key, ':', 2)::integer <= h.ayat
$$;
revoke execute on function private.hifdh_ayah_n(text) from public, anon, authenticated;

-- 3. The switch: far ahead until the night it goes live.
insert into private.rule_dates (rule, starts_at) values ('memorise_places', timestamptz '2999-01-01 00:00+00')
on conflict (rule) do nothing;

-- 4. Set, change or clear where one of the member's own memorised portions is. Clearing: both null.
create function public.set_quran_hifdh_place(p_space uuid, p_id uuid, p_first text, p_last text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  v_first integer := private.hifdh_ayah_n(btrim(p_first));
  v_last integer := private.hifdh_ayah_n(btrim(p_last));
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if coalesce((select r.starts_at from private.rule_dates r where r.rule = 'memorise_places'), 'infinity') > private.rules_now() then
    raise exception 'memorise_places_off' using errcode = '42501';
  end if;
  if (p_first is null) <> (p_last is null) then raise exception 'hifdh_place_both' using errcode = '22023'; end if;
  if p_first is not null and (v_first is null or v_last is null) then raise exception 'hifdh_place_no_ayah' using errcode = '22023'; end if;
  if v_first > v_last then raise exception 'hifdh_place_order' using errcode = '22023'; end if;
  update public.quran_hifdh_logs h
     set first_ayah = case when p_first is null then null else btrim(p_first) end,
         last_ayah = case when p_last is null then null else btrim(p_last) end
   where h.space_id = p_space and h.user_id = u and h.id = p_id and h.revises is null;
  if not found then raise exception 'portion_not_available' using errcode = '42501'; end if;
end $$;
revoke execute on function public.set_quran_hifdh_place(uuid, uuid, text, text) from public, anon;
grant execute on function public.set_quran_hifdh_place(uuid, uuid, text, text) to authenticated;
