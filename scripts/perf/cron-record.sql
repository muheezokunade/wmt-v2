-- SLOW-LIST: on a plain Postgres the stub's cron.schedule forgets the job. This one keeps it in cron.job, so the
-- scheduled jobs can be timed with the rest. Run after scripts/security/supabase-stub.sql, before the migrations.
create table if not exists cron.job (jobid bigserial primary key, schedule text, command text, nodename text default 'localhost',
  nodeport int default 5432, database text default current_database(), username text default current_user,
  active boolean default true, jobname text);
create or replace function cron.schedule(p_name text, p_schedule text, p_command text) returns bigint language sql as $$
  delete from cron.job where jobname = p_name;
  insert into cron.job (jobname, schedule, command) values (p_name, p_schedule, p_command) returning jobid;
$$;
create or replace function cron.unschedule(p_name text) returns boolean language sql as $$
  with gone as (delete from cron.job where jobname = p_name returning 1) select exists (select 1 from gone);
$$;
create or replace function cron.unschedule(p_id bigint) returns boolean language sql as $$
  with gone as (delete from cron.job where jobid = p_id returning 1) select exists (select 1 from gone);
$$;
create or replace function cron.alter_job(job_id bigint, schedule text default null, command text default null,
  database text default null, username text default null, active boolean default null) returns void language sql as $$
  update cron.job set schedule = coalesce(alter_job.schedule, job.schedule), command = coalesce(alter_job.command, job.command),
    active = coalesce(alter_job.active, job.active) where jobid = job_id;
$$;
-- Signed-in calls read the whole claims, as PostgREST sets them.
create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
create or replace function auth.role() returns text language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') $$;
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
