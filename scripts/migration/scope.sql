-- Which old-app members a run moves, into the temp table scope_old (id, email). Included by
-- run-and-compare.sql (dry run) and move.sql (production). Counts only, never an email.
--   -v families='Falah, Himmah, Sabr'  only those families (empty: everyone). Dec-56, beta 20 Dec.
--   -v moved_before=YYYY-MM-DD         leave out members moved before that date (migration.id_map):
--                                      the 1 Jan switch, so the beta families' history isn't run
--                                      again over the days they have lived in v2 since 20 Dec. A
--                                      date, not "already moved", so a re-run on the day still
--                                      finishes anyone that day's run left half done.
\if :{?families}
\else
  \set families ''
\endif
\if :{?moved_before}
\else
  \set moved_before ''
\endif
select set_config('wmt.families', :'families', false) as f,
       set_config('wmt.moved_before', :'moved_before', false) as n \gset scope_

drop table if exists scope_old;
create temp table scope_old (id uuid primary key, email text not null);
do $$
declare
  v_names text[] := array(select lower(btrim(x)) from unnest(string_to_array(current_setting('wmt.families'), ',')) x where btrim(x) <> '');
  v_name text;
  v_found integer;
begin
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
end $$;
