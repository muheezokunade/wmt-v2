-- F-03: durable bounded day close. No shared staging schedule is applied by this PR.
create table private.day_close_queue(
  space_id uuid not null,
  user_id uuid not null,
  day date not null,
  lock_due timestamptz not null,
  status text not null default 'pending' check (status in ('pending','retry','done','dead')),
  retry_at timestamptz not null default '-infinity',
  attempts integer not null default 0 check (attempts>=0),
  last_error text,
  finished_at timestamptz,
  primary key(space_id,user_id,day)
);
create index day_close_ready on private.day_close_queue(lock_due,space_id,user_id,day) where status in ('pending','retry');
create index day_close_dead on private.day_close_queue(space_id) where status='dead';
create index day_close_done on private.day_close_queue(finished_at) where status='done';
revoke all on private.day_close_queue from public,anon,authenticated;

create function private.enqueue_day_closes(p_at timestamptz,p_max_days integer,p_limit integer,p_space uuid default null)
returns integer language plpgsql security definer set search_path=''
as $$
declare v_count integer;
begin
  if p_at is null or p_max_days not between 1 and 60 or p_limit not between 1 and 500
    or p_max_days is null or p_limit is null then
    raise exception 'Invalid day close discovery bounds' using errcode='22023';
  end if;
  -- Reviewer item 3 (#294): lock_at was the costly part (a settings and time zone read per call, up to
  -- 63 calls per member). Each member's time zone and lock time are now read once, and the lock time
  -- rises with the day, so the oldest open day in the window is found first and only its lock is worked out.
  insert into private.day_close_queue(space_id,user_id,day,lock_due)
  select m.space_id,m.user_id,c.day,c.lock_due
  from public.memberships m
  join public.spaces s on s.id=m.space_id and s.status='active'
  -- offset 0 keeps the planner from inlining this and reading the time zone again at every use.
  cross join lateral (select private.member_time_zone(m.space_id,m.user_id) as tz offset 0) z
  cross join lateral (select (p_at at time zone z.tz)::date as today) local_day
  -- private.lock_at's own formula, with the time zone already read above (one read per member, not per day).
  cross join lateral (
    select coalesce((select st.lock_time from public.space_settings st where st.space_id=m.space_id),time '23:00') as lock_time offset 0
  ) lt
  left join lateral (
    select max(r.day) as last_day from public.day_results r where r.space_id=m.space_id and r.user_id=m.user_id
  ) last on true
  cross join lateral (
    select greatest((m.created_at at time zone z.tz)::date,coalesce(last.last_day+1,'-infinity'::date)) as from_day
  ) base
  -- The window starts p_max_days-1 days before the latest locked day (today, yesterday or the day
  -- before). Only a member that far behind needs it worked out.
  cross join lateral (
    select case when base.from_day>=local_day.today-(p_max_days-1) then base.from_day
      else greatest(base.from_day,
        (case when (((local_day.today)+case when lt.lock_time<=time '02:00' then 1 else 0 end)+lt.lock_time) at time zone z.tz<=p_at then local_day.today
              when (((local_day.today-1)+case when lt.lock_time<=time '02:00' then 1 else 0 end)+lt.lock_time) at time zone z.tz<=p_at then local_day.today-1
              else local_day.today-2 end)-(p_max_days-1)) end as day
  ) window_start
  cross join lateral (
    select d.day
      from generate_series(window_start.day,local_day.today,interval '1 day') d0(at)
      cross join lateral (select d0.at::date as day) d
     where not exists (select from private.day_close_queue q where q.space_id=m.space_id and q.user_id=m.user_id and q.day=d.day)
     order by d.day limit 1
  ) first_open
  cross join lateral (select first_open.day,(((first_open.day)+case when lt.lock_time<=time '02:00' then 1 else 0 end)+lt.lock_time) at time zone z.tz as lock_due) c
  where m.status='active' and (p_space is null or m.space_id=p_space)
    and not exists (select from private.day_close_queue q where q.space_id=m.space_id and q.user_id=m.user_id and q.status in ('pending','retry'))
    -- Its lock has passed (lock_at rises with the day, so this means it is on or before the latest locked day).
    and c.lock_due<=p_at
  order by c.lock_due,m.space_id,m.user_id limit p_limit
  on conflict(space_id,user_id,day) do nothing;
  get diagnostics v_count=row_count;
  return v_count;
end $$;

create function private.process_day_close_batch(p_at timestamptz,p_limit integer,p_space uuid default null,p_deadline timestamptz default null)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_space uuid := p_space;
  v_started timestamptz := clock_timestamp();
  v_error text;
  v_done integer := 0;
  v_failed integer := 0;
  v_skipped integer := 0;
  r private.day_close_queue%rowtype;
  v_active boolean;
  v_dead bigint;
begin
  if p_at is null or p_limit not between 1 and 500 or p_limit is null then
    raise exception 'Invalid day close batch bounds' using errcode='22023';
  end if;
  if v_space is null then
    select q.space_id into v_space from private.day_close_queue q
    where q.status in ('pending','retry') and q.lock_due<=p_at and q.retry_at<=p_at
      and not exists (select from private.day_close_queue prev where prev.space_id=q.space_id
        and prev.user_id=q.user_id and prev.day<q.day and prev.status in ('pending','retry'))
    order by q.lock_due,q.space_id,q.user_id,q.day limit 1;
  end if;
  for r in
    select q.* from private.day_close_queue q
    where q.space_id=v_space and q.status in ('pending','retry') and q.lock_due<=p_at and q.retry_at<=p_at
      and not exists (select from private.day_close_queue prev where prev.space_id=q.space_id
        and prev.user_id=q.user_id and prev.day<q.day and prev.status in ('pending','retry'))
    order by q.lock_due,q.user_id,q.day limit p_limit for update of q skip locked
  loop
    exit when p_deadline is not null and clock_timestamp()>=p_deadline;
    begin
      select exists(select from public.memberships m join public.spaces s on s.id=m.space_id and s.status='active'
                    where m.space_id=r.space_id and m.user_id=r.user_id and m.status='active') into v_active;
      if v_active and not exists(select from public.day_results d
            where d.space_id=r.space_id and d.user_id=r.user_id and d.day=r.day) then
        perform private.close_member_day(r.space_id,r.user_id,r.day);
      end if;
      update private.day_close_queue set status='done',attempts=attempts+1,last_error=null,finished_at=clock_timestamp()
      where space_id=r.space_id and user_id=r.user_id and day=r.day;
      if v_active then v_done:=v_done+1; else v_skipped:=v_skipped+1; end if;
    exception when others then
      get stacked diagnostics v_error=returned_sqlstate;
      update private.day_close_queue set status=case when attempts+1>=5 then 'dead' else 'retry' end,
        attempts=attempts+1,last_error=v_error,retry_at=p_at+interval '1 minute',
        finished_at=case when attempts+1>=5 then clock_timestamp() end
      where space_id=r.space_id and user_id=r.user_id and day=r.day;
      v_failed:=v_failed+1;
    end;
  end loop;
  select count(*) into v_dead from private.day_close_queue q where q.status='dead';
  perform public.record_job_run('wmt-close-due-days',v_started,v_failed=0 and v_dead=0,
    case when v_failed>0 then 'BATCH_FAILED' when v_dead>0 then 'DEAD_PENDING_REVIEW' end,v_done);
  return jsonb_build_object('closed',v_done,'failed',v_failed,'skipped',v_skipped,'dead',v_dead);
end $$;

-- Reviewer (#294, 13 Dec): one done row per member per day would grow forever. Discovery reads
-- day_results, not old queue rows, so done rows finished over 14 days ago can go, a bounded number per tick.
create function private.prune_day_close_queue(p_limit integer default 1000)
returns integer language plpgsql security definer set search_path=''
as $$
declare v_count integer;
begin
  if p_limit is null or p_limit not between 1 and 5000 then
    raise exception 'Invalid day close prune bound' using errcode='22023';
  end if;
  delete from private.day_close_queue q
  using (select space_id,user_id,day from private.day_close_queue
          where status='done' and finished_at<clock_timestamp()-interval '14 days'
          order by finished_at limit p_limit) old
  where q.space_id=old.space_id and q.user_id=old.user_id and q.day=old.day;
  get diagnostics v_count=row_count;
  return v_count;
end $$;

create or replace function private.close_due_days(p_max_days integer default 60)
returns integer language plpgsql security definer set search_path=''
as $$
declare
  v_now timestamptz:=private.rules_now();
  v_report jsonb;
  v_seen integer;
  v_deadline timestamptz:=clock_timestamp()+interval '45 seconds';
  v_remaining integer:=200;
  v_discover integer:=200;
  v_closed integer:=0;
begin
  if not pg_try_advisory_xact_lock(hashtext('wmt.close_due_days')) then return 0; end if;
  -- A soft deadline: finish the current item, but stop admitting new work.
  while v_remaining>0 and clock_timestamp()<v_deadline loop
    if v_discover>0 then
      v_discover:=v_discover-private.enqueue_day_closes(v_now,p_max_days,v_discover);
    end if;
    exit when clock_timestamp()>=v_deadline;
    v_report:=private.process_day_close_batch(v_now,v_remaining,null,v_deadline);
    v_seen:=(v_report->>'closed')::integer+(v_report->>'failed')::integer+(v_report->>'skipped')::integer;
    v_closed:=v_closed+(v_report->>'closed')::integer;
    exit when v_seen=0;
    v_remaining:=v_remaining-v_seen;
  end loop;
  perform private.prune_day_close_queue(1000);
  return v_closed;
end $$;
revoke execute on function private.enqueue_day_closes(timestamptz,integer,integer,uuid),
  private.process_day_close_batch(timestamptz,integer,uuid,timestamptz),
  private.prune_day_close_queue(integer) from public,anon,authenticated;

-- The batch already records a truthful receipt, including partial failures. Don't
-- record a second optimistic receipt for the same batch in the heartbeat wrapper.
create or replace function private.run_job(p_job text)
returns void language plpgsql security definer set search_path=''
as $$
declare v_started timestamptz := clock_timestamp(); v_error text;
begin
  case p_job
    when 'wmt-close-due-days' then perform private.close_due_days(); return;
    when 'wmt-queue-notifications' then perform private.queue_due_notifications();
    when 'wmt-expire-extension-requests' then perform private.expire_extension_requests();
    when 'wmt-trial-payments' then perform private.trial_payments();
    when 'wmt-block-lapsed-memberships' then perform private.block_lapsed_memberships();
    when 'wmt-renewal-reminders' then perform private.renewal_reminders();
    when 'wmt-expire-pardons' then perform private.expire_pardons();
    when 'queue-learn-milestones' then perform private.queue_learn_milestones();
    when 'wmt-end-cancelled-memberships' then perform private.end_cancelled_memberships();
    when 'wmt-family-prompts' then perform private.post_family_prompts();
    else raise exception 'Unknown cron job' using errcode='22023';
  end case;
  perform public.record_job_run(p_job,v_started,true);
exception when others then
  get stacked diagnostics v_error = returned_sqlstate;
  perform public.record_job_run(p_job,v_started,false,v_error);
end;
$$;

-- Name-preserving cadence change; this PR only applies it in disposable CI.
update private.job_expectations set max_age=interval '2 minutes' where job='wmt-close-due-days';
select cron.schedule('wmt-close-due-days','* * * * *', $$select private.run_job('wmt-close-due-days');$$);
