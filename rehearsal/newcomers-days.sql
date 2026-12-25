-- The twelve days, Saturday 26 December 10:20 to Wednesday 6 January 23:50 Lagos, every 10 minutes, each job at its time
-- (run_job, as pg_cron does). What each newcomer is told (notifications, WhatsApp), what's asked (missed-day items, the fee),
-- and twice a day what Today reads (my_day) and the membership row.
\set ON_ERROR_STOP on
set client_min_messages = warning;

create or replace function rehearsal.snap(p_at timestamptz, p_label text) returns void language plpgsql as $$
declare r record; v_space uuid := (select id from public.spaces where slug = 'wmt'); v jsonb;
begin
  for r in select * from rehearsal.nc where n > 0 loop
    perform rehearsal.as_user(r.id);
    execute 'set local role authenticated';
    begin
      v := public.my_day(v_space);
    exception when others then v := jsonb_build_object('error', sqlerrm);
    end;
    execute 'reset role';
    insert into rehearsal.daily values (p_at, (p_at at time zone 'Africa/Lagos')::date, r.n, r.kind, p_label, jsonb_build_object(
      'day', v ->> 'day', 'rules_first', v -> 'rules_first', 'day_off', v -> 'day_off', 'has_goals', v -> 'has_goals', 'plan_month', v -> 'plan_month',
      'result', v -> 'result', 'yesterday', v -> 'yesterday', 'family', v -> 'family' ->> 'name', 'stats', v -> 'stats', 'error', v -> 'error',
      'tasks', (select jsonb_agg(jsonb_build_object('t', t ->> 'title', 'done', t -> 'done')) from jsonb_array_elements(v -> 'tasks') t),
      'sub', (select jsonb_build_object('status', s.status, 'trial_ends_at', s.trial_ends_at, 'period_end', s.current_period_end, 'free_until', s.free_until, 'grace', s.grace_ends_at)
                from public.subscriptions s where s.user_id = r.id),
      'owed', (select jsonb_agg(jsonb_build_object('kind', m.kind, 'day', m.day, 'status', m.status, 'due', m.due_at, 'amount', m.amount_kobo, 'for', m.member_id = r.id))
                 from public.miss_items m where m.owner_id = r.id and m.status in ('open', 'submitted'))));
  end loop;
  perform rehearsal.as_user(null);
end $$;

create or replace function rehearsal.step(p_at timestamptz) returns void language plpgsql as $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_local timestamp := p_at at time zone 'Africa/Lagos';
  v_day date := (p_at at time zone 'Africa/Lagos')::date;
  v_min int := extract(minute from p_at)::int;
  v_hour int := extract(hour from v_local)::int;
  r record;
  v_ref text;
  v_family uuid;
begin
  perform set_config('wmt.test_now', p_at::text, false);
  perform rehearsal.as_user(null);
  if v_min = 10 then perform private.run_job('wmt-trial-payments'); perform private.run_job('wmt-block-lapsed-memberships'); end if;
  if v_min = 40 then perform private.run_job('wmt-renewal-reminders'); end if;
  if v_min % 10 = 0 then perform private.run_job('wmt-expire-extension-requests'); end if;
  if v_min = 20 then perform private.run_job('wmt-expire-pardons'); end if;
  if v_min in (0, 20, 30, 50) then perform private.run_job('wmt-queue-notifications'); end if;
  if extract(hour from p_at)::int = 0 and v_min = 20 then perform private.run_job('wmt-end-cancelled-memberships'); end if;
  if extract(hour from p_at)::int = 7 and v_min = 0 and extract(isodow from p_at)::int in (1, 4) then perform private.run_job('wmt-family-prompts'); end if;
  perform private.run_job('wmt-close-due-days');

  -- 21:00 Lagos: the ticks of the day.
  if v_hour = 21 and v_min = 0 then
    for r in select nc.n, nc.id, nc.kind, t.id as task, t.title, t.builtin from rehearsal.nc nc cross join lateral private.tasks_on(v_space, nc.id, v_day) t
              where nc.kind in ('all', 'pays', 'never', 'nogoals', 'some')
                and (nc.kind <> 'some' or extract(day from v_day)::int % 2 = 1 or t.builtin = 'fajr') loop
      perform rehearsal.as_user(r.id);
      begin
        execute 'set local role authenticated';
        perform public.set_task_done(r.task, v_day, true, gen_random_uuid(), p_at);
        execute 'reset role';
      exception when others then
        execute 'reset role';
        perform rehearsal.note(p_at, r.n, 'tick refused', r.title || ': ' || sqlerrm);
      end;
    end loop;
    perform rehearsal.as_user(null);
  end if;

  -- Monday 28 December 12:00 Lagos: "pays" pays by transfer from Membership (confirmed by the Worker once Paystack says so).
  if p_at = '2026-12-28 11:00+00' then
    for r in select * from rehearsal.nc where kind = 'pays' loop
      begin
        -- The payments Worker starts the checkout for her (service role), then confirms it.
        v_ref := public.begin_membership_payment(v_space, r.id, 'qa-new-' || r.n || '@example.test', null) ->> 'reference';
        perform public.apply_payment_success(v_ref, jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN',
          'id', abs(hashtext(v_ref)), 'paid_at', p_at::text, 'channel', 'bank_transfer'));
        perform rehearsal.note(p_at, r.n, 'paid by transfer', v_ref);
      exception when others then
        execute 'reset role';
        perform rehearsal.note(p_at, r.n, 'paying failed', sqlerrm);
      end;
    end loop;
    perform rehearsal.as_user(null);
  end if;

  -- 08:00 Lagos: "some" records the voice note owed for yesterday (a stored 5-minute file, as the files Worker makes it).
  -- Nobody hands in a donation proof.
  if v_hour = 8 and v_min = 0 then
    for r in select nc.n, nc.id, nc.kind, m.id as item, m.kind as item_kind, m.min_seconds from rehearsal.nc nc
               join public.miss_items m on m.owner_id = nc.id and m.status = 'open' and m.kind in ('reflection_note', 'buddy_note')
              where nc.kind = 'some' loop
      declare v_file uuid;
      begin
        insert into public.files (space_id, owner_id, kind, r2_key, mime, size_bytes, duration_seconds, stored_at)
        values (v_space, r.id, r.item_kind::text, 'rehearsal/' || gen_random_uuid(), 'audio/webm', 900000, coalesce(r.min_seconds, 300) + 5, p_at)
        returning id into v_file;
        perform rehearsal.as_user(r.id);
        execute 'set local role authenticated';
        perform public.submit_miss_item(r.item, v_file);
        execute 'reset role';
        perform rehearsal.note(p_at, r.n, 'voice note sent', r.item_kind::text);
      exception when others then
        execute 'reset role';
        perform rehearsal.note(p_at, r.n, 'voice note refused', sqlerrm);
      end;
    end loop;
    perform rehearsal.as_user(null);
  end if;

  -- Saturday 2 January 12:00 Lagos: the owner makes a family of the six, and pairs two sisters and two brothers.
  if p_at = '2027-01-02 11:00+00' then
    perform rehearsal.as_user((select id from rehearsal.nc where n = 0));
    execute 'set local role authenticated';
    v_family := public.create_family(v_space, 'Rehearsal');
    for r in select * from rehearsal.nc where n > 0 order by n loop perform public.add_family_member(v_family, r.id); end loop;
    perform public.set_buddy_pair(v_family, (select id from rehearsal.nc where n = 1), (select id from rehearsal.nc where n = 5), 'buddy', '{}');
    perform public.set_buddy_pair(v_family, (select id from rehearsal.nc where n = 3), (select id from rehearsal.nc where n = 4), 'buddy', '{}');
    execute 'reset role';
    perform rehearsal.as_user(null);
    insert into rehearsal.seen select p_at, v_day, n, kind, 'placed', 'family Rehearsal' || case when n in (1, 5, 3, 4) then ', with a buddy' else ', no buddy (odd one)' end
      from rehearsal.nc where n > 0;
  end if;

  -- What reached each newcomer in this step.
  insert into rehearsal.seen
  select p_at, v_day, nc.n, nc.kind, 'notice' || case when n.urgent then ' (urgent)' else '' end, n.title || ' — ' || n.body || ' [' || n.url || ']'
    from public.notifications n join rehearsal.nc nc on nc.id = n.user_id
   where not exists (select 1 from rehearsal.noted x where x.id = n.id);
  insert into rehearsal.seen
  select p_at, v_day, nc.n, nc.kind, 'whatsapp', w.template || ' ' || array_to_string(w.fields, ' | ')
    from public.whatsapp_messages w join rehearsal.nc nc on nc.id = w.user_id
   where not exists (select 1 from rehearsal.noted x where x.id = w.id);
  insert into rehearsal.noted select n.id from public.notifications n where n.user_id in (select id from rehearsal.nc) on conflict do nothing;
  insert into rehearsal.noted select w.id from public.whatsapp_messages w where w.user_id in (select id from rehearsal.nc) on conflict do nothing;

  if (v_hour = 22 and v_min = 50) or (v_hour = 8 and v_min = 0) then
    perform rehearsal.snap(p_at, case when v_hour = 8 then 'morning' else 'evening' end);
  end if;
end $$;

do $$
declare t timestamptz := '2026-12-26 09:20+00';
begin
  while t <= '2027-01-06 22:50+00' loop
    perform rehearsal.step(t);
    t := t + interval '10 minutes';
  end loop;
end $$;
select count(*) as seen from rehearsal.seen;
