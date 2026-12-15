-- #295: checkpoint each ordered (Space, source) sweep in the same transaction
-- as its inserts. No change to sender claims, payments, cron or the F-07 wrapper.
create table private.producer_progress (
  producer text primary key check (producer in ('recurring','renewal')),
  window_start timestamptz not null,
  last_space uuid,
  last_source uuid,
  check ((last_space is null) = (last_source is null))
);
revoke all on private.producer_progress from public, anon, authenticated;

create index memberships_active_sweep on public.memberships (space_id,id) where status='active';
create index subscriptions_reminder_sweep on public.subscriptions (space_id,id)
  where status='active' and not cancel_at_period_end and next_charge_at is not null;

create function private.producer_page(p_job text, p_limit integer default 500)
returns table(source_id uuid)
language plpgsql security definer set search_path=''
set plan_cache_mode='force_custom_plan'
as $$
declare
  v_now timestamptz := private.rules_now();
  v_window timestamptz;
  v_cursor private.producer_progress%rowtype;
  v_row record;
  v_count integer := 0;
  v_space uuid;
  v_id uuid;
begin
  if p_limit is null or p_limit not between 1 and 500 then
    raise exception 'Invalid producer page size' using errcode='22023';
  end if;
  case p_job
    when 'recurring' then v_window := date_bin(interval '15 minutes',v_now,timestamptz '2000-01-01 00:05+00');
    when 'renewal' then v_window := date_bin(interval '1 hour',v_now,timestamptz '2000-01-01 00:40+00');
    else raise exception 'Unknown producer' using errcode='22023';
  end case;
  if not pg_try_advisory_xact_lock(295,case p_job when 'recurring' then 1 else 2 end) then return; end if;
  select * into v_cursor from private.producer_progress where producer=p_job for update;
  -- A null key means we completed this window. An unfinished sweep must
  -- continue across ticks, otherwise large Spaces starve the next Space.
  if v_cursor.last_space is null and v_cursor.window_start = v_window then return; end if;
  v_window := case when v_cursor.last_space is null then v_window else v_cursor.window_start end;

  -- The extra row tells us if there is another page. Evaluate due times at
  -- processing time so an overdue reminder is never sent from an old snapshot.
  for v_row in
    select x.space_id, x.id from (
      select ms.space_id, ms.id from public.memberships ms
        join public.spaces sp on sp.id=ms.space_id and sp.status='active'
        where p_job='recurring' and ms.status='active'
          and (v_cursor.last_space is null or (ms.space_id,ms.id) > (v_cursor.last_space,v_cursor.last_source))
      union all
      select s.space_id, s.id from public.subscriptions s
        where p_job='renewal' and s.status='active' and not s.cancel_at_period_end
          and s.next_charge_at is not null and s.next_charge_at > v_now + interval '12 hours'
          and s.next_charge_at <= v_now + interval '36 hours'
          and (v_cursor.last_space is null or (s.space_id,s.id) > (v_cursor.last_space,v_cursor.last_source))
    ) x order by x.space_id,x.id limit p_limit+1
  loop
    v_count := v_count+1;
    exit when v_count > p_limit;
    v_space := v_row.space_id;
    v_id := v_row.id;
    source_id := v_id;
    return next;
  end loop;
  insert into private.producer_progress(producer,window_start,last_space,last_source)
    values(p_job,v_window,case when v_count>p_limit then v_space end,case when v_count>p_limit then v_id end)
    on conflict(producer) do update set window_start=excluded.window_start,
      last_space=excluded.last_space,last_source=excluded.last_source;
end;
$$;
revoke execute on function private.producer_page(text,integer) from public,anon,authenticated;

-- Restrict just the two loop sources. Retain the installed message copy,
-- local-date/currency logic (#329), grants, signatures and existing dedupe keys.
-- Fail the migration if either source has changed instead of silently skipping it.
do $migration$
declare
  f record;
  definition text;
begin
  for f in select * from (values
    ('private.queue_due_notifications()'::regprocedure, 'from public.memberships ms', 'ms', 'recurring'),
    ('private.renewal_reminders()'::regprocedure, 'from public.subscriptions s', 's', 'renewal')
  ) as sources(fn,anchor,alias_name,job)
  loop
    definition := pg_get_functiondef(f.fn);
    if array_length(string_to_array(definition,f.anchor),1) is distinct from 2 then
      raise exception 'Unexpected producer definition for %', f.job;
    end if;
    execute replace(definition,f.anchor,f.anchor ||
      format(' join private.producer_page(%L) page on page.source_id = %I.id',f.job,f.alias_name));
  end loop;
end
$migration$;
