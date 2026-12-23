-- Which old-app members a run moves, into the temp table scope_old (id, email). Included by
-- run-and-compare.sql (dry run) and move.sql (production). Counts only, never an email.
--   -v families='Falah, Himmah, Sabr'  only those families (empty: everyone). Dec-56, beta 20 Dec.
--   -v moved_before=YYYY-MM-DD         leave out members moved before that date (migration.id_map):
--                                      the 1 Jan switch, so the beta families' history isn't run
--                                      again over the days they have lived in v2 since 20 Dec. A
--                                      date, not "already moved", so a re-run on the day still
--                                      finishes anyone that day's run left half done.
--   -v running_on=YYYY-MM-DD           only members whose confirmed old-app membership is still running
--                                      after that date (Muheez, 22 Dec: "only those with a running
--                                      membership"). The same rule as step 10 (migration.run_records):
--                                      the latest confirmed paid month, plus one month. Someone already
--                                      moved stays in, so the compare still counts them.
\if :{?families}
\else
  \set families ''
\endif
\if :{?moved_before}
\else
  \set moved_before ''
\endif
\if :{?running_on}
\else
  \set running_on ''
\endif
select set_config('wmt.families', :'families', false) as f,
       set_config('wmt.running_on', :'running_on', false) as r,
       set_config('wmt.moved_before', :'moved_before', false) as n \gset scope_

drop table if exists scope_old;
create temp table scope_old (id uuid primary key, email text not null);
drop table if exists scope_left_out;
create temp table scope_left_out (id uuid primary key);
do $$
declare
  v_names text[] := array(select lower(btrim(x)) from unnest(string_to_array(current_setting('wmt.families'), ',')) x where btrim(x) <> '');
  v_name text;
  v_found integer;
begin
  -- A stray comma or space names no family, and must never mean "everyone".
  if cardinality(v_names) = 0 and current_setting('wmt.families') <> '' then
    raise exception 'families is "%", which names no family. Leave it empty for everyone.', current_setting('wmt.families');
  end if;
  if cardinality(v_names) = 0 then
    insert into scope_old select id, email from migration.old_users;
  else
    -- Each name must match exactly one old family (case, spaces and a leading "Family" ignored), or the run stops.
    foreach v_name in array v_names loop
      select count(*) into v_found from migration.old_families
       where lower(btrim(name)) in (v_name, 'family ' || v_name);   -- the old app says "Family Falah"
      if v_found <> 1 then
        raise exception 'Family "%" matches % old families (need exactly 1). The old families are: %', v_name, v_found,
          (select string_agg(name, ' | ' order by name) from migration.old_families);
      end if;
    end loop;
    insert into scope_old
    select u.id, u.email from migration.old_users u
      join migration.old_family_members fm on fm.user_id = u.id
      join migration.old_families f on f.id = fm.family_id
     where lower(btrim(f.name)) = any (v_names)
        or lower(btrim(f.name)) = any (array(select 'family ' || n from unnest(v_names) n))
    on conflict do nothing;
  end if;
  if current_setting('wmt.moved_before') <> '' then
    delete from scope_old s using migration.id_map m
     where m.old_table = 'users' and m.old_id = s.id::text
       and m.moved_at < (current_setting('wmt.moved_before')::date::timestamp at time zone 'Africa/Lagos');
  end if;
  if current_setting('wmt.running_on') <> '' then
    with gone as (
      delete from scope_old s
       where not exists (select 1 from migration.old_membership_payments p
                          where p.user_id = s.id and p.confirmed and p.confirmed_at is not null
                            and p.month_start + interval '1 month' > current_setting('wmt.running_on')::date)
         and not exists (select 1 from migration.id_map m where m.old_table = 'users' and m.old_id = s.id::text)
      returning s.id)
    insert into scope_left_out select id from gone;
  end if;
end $$;
-- Who the running-membership rule leaves behind, so nobody active is missed (counts only).
select :'running_on' <> '' as scope_running_only \gset
\if :scope_running_only
  \echo 'Left on the old app, no running membership (counts only):'
  select count(*) as left_out,
         count(*) filter (where exists (select 1 from migration.old_checkins c where c.user_id = l.id and c.completed
                                           and c.date > least(current_setting('wmt.running_on')::date, (now() at time zone 'Africa/Lagos')::date) - 14)) as ticked_in_last_14_days,
         count(*) filter (where u.is_admin) as admins,
         count(*) filter (where u.created_at > least(current_setting('wmt.running_on')::date, (now() at time zone 'Africa/Lagos')::date) - 30) as joined_in_last_30_days,
         count(*) filter (where exists (select 1 from migration.old_membership_payments p where p.user_id = l.id
                                           and not (p.confirmed and p.confirmed_at is not null)
                                           and p.month_start + interval '1 month' > current_setting('wmt.running_on')::date)) as payment_not_confirmed
    from scope_left_out l join migration.old_users u on u.id = l.id;
\endif
