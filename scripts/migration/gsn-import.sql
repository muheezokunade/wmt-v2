-- GSN-2027 (#27, Reviewer 19 Dec 22:45): copy the old /2027 page's Goal-Setting Night registrations into
-- public.event_registrations (event 'gsn-2027'). Needs migration 20270221830000.
--
-- Safe to run again: one row per email, and a person who already registered on the new page keeps what they
-- entered there (on conflict do nothing). Rows the old page has that the new checks refuse (no last name, a
-- number that isn't a WhatsApp number, no area) are counted and left out, never half-copied. Counts only are printed.
--
-- TODO (Reviewer, 20 Dec): the old table's columns aren't known yet. Load the old rows into
-- migration.old_gsn_registrations (the CREATE below is the shape this script reads) and fill in the mapping in
-- step 2 where it says TODO. Until then the script stops at step 1 with "TODO: map the old columns".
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
  if private.event_space('gsn-2027') is null then raise exception 'no WMT space: run this where WMT exists'; end if;
  select count(*) into v_old from migration.old_gsn_registrations;
  select count(*) into v_before from public.event_registrations where event_key = 'gsn-2027';

  -- 2. TODO: map the old columns. Each output column must pass the table's checks; the shape is filled in, the
  --    expressions are placeholders until the old columns are known. Remove this raise once the mapping is done.
  raise exception 'TODO: map the old columns (old rows waiting: %)', v_old;

  create temporary table gsn_mapped on commit drop as
  select lower(btrim(o.raw ->> 'email'))                                   as email,        -- TODO
         btrim(o.raw ->> 'first_name')                                     as first_name,   -- TODO
         btrim(o.raw ->> 'last_name')                                      as last_name,    -- TODO
         o.raw ->> 'whatsapp'                                              as whatsapp,     -- TODO: +234…, as normalizeWhatsapp does
         lower(o.raw ->> 'gender')                                         as gender,       -- TODO: brother / sister
         array(select lower(jsonb_array_elements_text(o.raw -> 'pillars'))) as pillars,     -- TODO: faith/health/learning/work, at most 2
         coalesce((o.raw ->> 'reminder')::boolean, false)                  as reminder_ok,  -- TODO
         coalesce((o.raw ->> 'contact')::boolean, false)                   as contact_ok,   -- TODO
         coalesce(o.created_at, now())                                     as created_at
    from migration.old_gsn_registrations o;

  -- 3. Keep the rows that pass every check, newest first per email.
  create temporary table gsn_ok on commit drop as
  select distinct on (m.email) m.*
    from gsn_mapped m
   where char_length(m.email) <= 254 and m.email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     and char_length(coalesce(m.first_name, '')) between 1 and 80 and char_length(coalesce(m.last_name, '')) between 1 and 80
     and coalesce(m.whatsapp, '') ~ '^\+[1-9][0-9]{7,14}$' and m.gender in ('brother', 'sister')
     and cardinality(m.pillars) between 1 and 2 and m.pillars <@ array['faith', 'health', 'learning', 'work']::text[]
   order by m.email, m.created_at desc;
  select count(*) into v_ok from gsn_ok;

  insert into public.event_registrations (event_key, first_name, last_name, email, whatsapp, gender, pillars,
                                          reminder_ok, contact_ok, source, created_at, updated_at)
  select 'gsn-2027', first_name, last_name, email, whatsapp, gender, pillars, reminder_ok, contact_ok, 'import',
         created_at, now()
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
