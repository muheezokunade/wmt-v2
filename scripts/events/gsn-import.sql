-- EVENTS (#27, Reviewer 20 Dec, item 7): copy the old page's Goal-Setting Night registrations into
-- public.event_registrations for the event 'goal-setting-night-2027'. Needs migration 20270221850000.
--
-- Safe to run again: one row per email, and a person who already registered on the new page keeps what they
-- entered there (on conflict do nothing). Rows the old page has that the new checks refuse (no first name, a number
-- that isn't a WhatsApp number) are counted and left out, never half-copied. Counts only are printed.
--
-- TODO (Reviewer): the old table's columns aren't known yet. Load the old rows into
-- migration.old_gsn_registrations (the CREATE below is the shape this script reads) and fill in the mapping in
-- step 2 where it says TODO. Until then the script stops at step 2 with "TODO: map the old columns".
--
-- How to run (SQL Editor or psql): leave apply as 'no' for a dry run (it ends with an error starting "DRY RUN" that
-- gives the counts and changes nothing), then set it to 'yes'.
select set_config('gsn_import.apply', coalesce(nullif(current_setting('gsn_import.apply', true), ''), 'no'), false) as apply;

-- 1. Where the old rows go first (raw, as exported).
create table if not exists migration.old_gsn_registrations (
  old_id      text primary key,
  raw         jsonb not null,        -- TODO: or one column per old field, once the Reviewer gives them
  created_at  timestamptz
);

do $$
declare
  v_apply boolean := current_setting('gsn_import.apply') = 'yes';
  v_old int;
  v_before int;
  v_ok int;
  v_added int := 0;
begin
  if not exists (select 1 from public.events where key = 'goal-setting-night-2027') then
    raise exception 'no goal-setting-night-2027 event: run this where migration 20270221850000 seeded it';
  end if;
  select count(*) into v_old from migration.old_gsn_registrations;
  select count(*) into v_before from public.event_registrations where event_key = 'goal-setting-night-2027';

  -- 2. TODO: map the old columns. Each output column must pass the table's checks; the shape is filled in, the
  --    expressions are placeholders until the old columns are known. Remove this raise once the mapping is done.
  raise exception 'TODO: map the old columns (old rows waiting: %)', v_old;

  create temporary table gsn_mapped on commit drop as
  select lower(btrim(o.raw ->> 'email'))                  as email,        -- TODO
         btrim(o.raw ->> 'first_name')                    as first_name,   -- TODO
         o.raw ->> 'whatsapp'                             as whatsapp,     -- TODO: +234…, as normalizeWhatsapp does
         coalesce((o.raw ->> 'reminder')::boolean, false) as reminder_ok,  -- TODO
         coalesce((o.raw ->> 'contact')::boolean, false)  as contact_ok,   -- TODO
         coalesce(o.created_at, now())                    as created_at
    from migration.old_gsn_registrations o;

  -- 3. Keep the rows that pass every check, newest first per email.
  create temporary table gsn_ok on commit drop as
  select distinct on (m.email) m.*
    from gsn_mapped m
   where char_length(m.email) <= 254 and m.email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     and char_length(coalesce(m.first_name, '')) between 1 and 80
     and coalesce(m.whatsapp, '') ~ '^\+[1-9][0-9]{7,14}$'
   order by m.email, m.created_at desc;
  select count(*) into v_ok from gsn_ok;

  insert into public.event_registrations (event_key, first_name, email, whatsapp, reminder_ok, contact_ok, source, created_at, updated_at)
  select 'goal-setting-night-2027', first_name, email, whatsapp, reminder_ok, contact_ok, 'import', created_at, now()
    from gsn_ok
  on conflict (event_key, email) do nothing;
  get diagnostics v_added = row_count;

  if not v_apply then
    raise exception 'DRY RUN (nothing changed): old rows %, pass the checks %, would add %, already registered %, left out %',
      v_old, v_ok, v_added, v_before, v_old - v_ok;
  end if;
  raise notice 'Imported: old rows %, pass the checks %, added %, already registered %, left out %',
    v_old, v_ok, v_added, v_before, v_old - v_ok;
end
$$;
