-- WHATSAPP-NUMBERS (#830, 27 Dec): loads old_numbers.csv (numbers-export.sql) into private.moved_whatsapp for the people
-- who moved (migration.id_map, old_table 'users'). One number each: the old app's WhatsApp number first, then the phone
-- number on its onboarding form, then the one on its profile; each in international form (private.whatsapp_e164), and one
-- that can't be read is passed over. A number already there is never replaced. Prints counts only, never a person or a
-- number. A dry run unless -v apply=yes: everything is done, counted and then undone.
--   psql "$DB_URL" -q -f numbers-load.sql                 (dry run)
--   psql "$DB_URL" -q -v apply=yes -f numbers-load.sql    (the real one)
\set ON_ERROR_STOP on
\if :{?apply}
\else
  \set apply no
\endif
\pset pager off
\pset format unaligned
\pset tuples_only on
\pset fieldsep ': '
begin;
set local statement_timeout = '120s';

create temp table old_numbers (old_id text not null, source text not null, phone text) on commit drop;
\copy old_numbers from 'old_numbers.csv' csv header
do $$ begin
  if exists (select 1 from old_numbers where source not in ('old_app_whatsapp', 'old_app_onboarding_phone', 'old_app_profile_phone')) then
    raise exception 'numbers: the file has a source this script doesn''t know';
  end if;
end $$;

-- The people who moved, by their account here.
create temp table moved on commit drop as
select distinct m.old_id, m.new_id
  from migration.id_map m join public.profiles p on p.id = m.new_id
 where m.old_table = 'users';

-- One number per person.
create temp table best on commit drop as
select distinct on (mv.new_id) mv.new_id, n.source, private.whatsapp_e164(n.phone) as phone
  from old_numbers n join moved mv on mv.old_id = n.old_id
 where private.whatsapp_e164(n.phone) is not null
 order by mv.new_id,
          case n.source when 'old_app_whatsapp' then 1 when 'old_app_onboarding_phone' then 2 else 3 end,
          private.whatsapp_e164(n.phone);

create temp table loaded on commit drop as
with ins as (
  insert into private.moved_whatsapp (user_id, phone, source)
  select b.new_id, b.phone, b.source from best b
  on conflict (user_id) do nothing
  returning user_id
) select user_id from ins;

select 'moved people', count(distinct new_id) from moved
union all select 'found (a number that can be read)', count(*) from best
union all select 'loaded', count(*) from loaded
union all select 'kept (already had one)', (select count(*) from best) - (select count(*) from loaded)
union all select 'no number', count(distinct mv.new_id) from moved mv
           where not exists (select 1 from old_numbers n join moved x on x.old_id = n.old_id where x.new_id = mv.new_id)
union all select 'couldn''t be read', count(distinct mv.new_id) from moved mv
           where exists (select 1 from old_numbers n join moved x on x.old_id = n.old_id where x.new_id = mv.new_id)
             and not exists (select 1 from best b where b.new_id = mv.new_id)
union all select 'in the file, never moved', count(distinct n.old_id) from old_numbers n
           where not exists (select 1 from moved mv where mv.old_id = n.old_id);

select :'apply' = 'yes' as keep \gset
\if :keep
  commit;
  \echo 'Saved.'
\else
  rollback;
  \echo 'Dry run: nothing saved.'
\endif
