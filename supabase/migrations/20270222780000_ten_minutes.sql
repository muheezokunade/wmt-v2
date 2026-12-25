-- TEN-MINUTES (Muheez, 24 Dec): a voice note may be up to 10 minutes long (was 5). Only the most a note may be: the least a
-- missed day asks for (min_seconds) is the same. No row changes, and every row there fits the wider check.
--
-- This goes first, then the files Worker, then the app: each allows no more than the one before it.
-- It needs public.files to itself for a moment. It doesn't wait long for that, because everyone who asks after it waits behind it.
do $$
declare
  v_before text := current_setting('lock_timeout');
  v_until timestamptz := clock_timestamp() + interval '60 seconds';  -- then it stops, nothing done, and the release tries again later
begin
  if not exists (select from pg_constraint where conrelid = 'public.files'::regclass and conname = 'files_duration_seconds_check'
                   and pg_get_constraintdef(oid) like '%<= 300%') then
    raise exception 'TEN-MINUTES: files_duration_seconds_check has changed; update this migration';
  end if;
  loop
    begin
      perform set_config('lock_timeout', '2s', true);
      alter table public.files
        drop constraint files_duration_seconds_check,
        add constraint files_duration_seconds_check check (duration_seconds between 1 and 600);
      exit;
    exception when lock_not_available then
      if clock_timestamp() > v_until then raise exception 'TEN-MINUTES: files stayed in use too long; run this update again'; end if;
      perform pg_sleep(0.1);
    end;
  end loop;
  perform set_config('lock_timeout', v_before, true);
end $$;
