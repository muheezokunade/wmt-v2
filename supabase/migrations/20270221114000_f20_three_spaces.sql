-- F-20 (#273): Spaces in other time zones get their family check-in on their own Monday and
-- Thursday, from 08:00 local. Before this, "today" was Lagos and the job ran once at 07:00 UTC, so a
-- Los Angeles Space got its "Monday check-in" at 23:00 on Sunday.
-- The job now runs hourly; each family gets at most one prompt per local day. A Space with no
-- settings row keeps Lagos (as private.space_today does).
create or replace function private.post_family_prompts()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := private.rules_now();
  v_count integer;
begin
  with families as (
    select f.space_id, f.id, coalesce(ss.default_time_zone, 'Africa/Lagos') as zone
      from public.buddy_families f
      join public.spaces sp on sp.id = f.space_id and sp.status = 'active'
      left join public.space_settings ss on ss.space_id = f.space_id
     where f.archived_at is null
  ), local as (
    select space_id, id, zone, (v_now at time zone zone) as ts from families
  )
  insert into public.family_posts (space_id, family_id, author_id, kind, body, created_at)
  select l.space_id, l.id, null, 'prompt',
         case extract(isodow from l.ts)
           when 1 then 'Monday check-in: what''s the one thing you''re focusing on this week?'
           else 'Thursday check-in: how is your week going? Share a win, or say where you need a hand.'
         end,
         v_now
    from local l
   where extract(isodow from l.ts) in (1, 4)
     and l.ts::time >= time '08:00'
     and not exists (select 1 from public.family_posts fp where fp.family_id = l.id and fp.kind = 'prompt'
                       and (fp.created_at at time zone l.zone)::date = l.ts::date);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke execute on function private.post_family_prompts() from public, anon, authenticated;

select cron.schedule('wmt-family-prompts', '0 * * * *', $$select private.run_job('wmt-family-prompts');$$);
-- The heartbeat now expects an hourly run instead of 07:00 UTC on Mondays and Thursdays.
update private.job_expectations set max_age = interval '65 minutes', calendar_hour = null, calendar_iso_days = null
 where job = 'wmt-family-prompts';
