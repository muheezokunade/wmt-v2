-- Dec-45 (revised 5 Dec), follow-up to 20270203095000: the dry run on main showed 3 moved members
-- with XP above 0 after the move. migration.run_history already writes no XP, but migration.run
-- (members, goals, check-ins) and migration.run_records (journal, reviews and other records) run in
-- their own transactions, and their triggers could award XP. Both now run with wmt.migrating on,
-- so xp_gate drops every XP row there too. The steps themselves are unchanged (renamed).

alter function migration.run(text) rename to run_steps;
create function migration.run(p_email text default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  r jsonb;
begin
  perform set_config('wmt.migrating', 'on', true);
  r := migration.run_steps(p_email);
  perform set_config('wmt.migrating', 'off', true);
  return r;
end;
$$;

alter function migration.run_records(text, date) rename to run_records_steps;
create function migration.run_records(p_email text default null, p_cutover date default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  r jsonb;
begin
  perform set_config('wmt.migrating', 'on', true);
  r := migration.run_records_steps(p_email, p_cutover);
  perform set_config('wmt.migrating', 'off', true);
  return r;
end;
$$;

revoke execute on function migration.run(text), migration.run_steps(text),
  migration.run_records(text, date), migration.run_records_steps(text, date)
  from public, anon, authenticated;
