-- Reviewer (#27, 6 Dec): in verse mode the translation is on by default.
-- The reader's preferences were stored with show_translation false for everyone (it was the column
-- default, written into every row), so no member ever chose "off". Turn it on once for all, and make
-- it the default for new members. Anyone can still switch it off in Reading settings.
alter table public.quran_profiles alter column reader_preferences set default
  '{"mode":"mushaf","script":"qpc","arabic_size":2,"translation_size":2,"show_translation":true,"reciter":null}';

update public.quran_profiles
   set reader_preferences = jsonb_set(reader_preferences, '{show_translation}', 'true')
 where coalesce((reader_preferences ->> 'show_translation')::boolean, false) = false;
