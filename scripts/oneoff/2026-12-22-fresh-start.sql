-- One-off, Muheez 22 Dec ("clear out yesterday's penalty, just make yesterday a free day"): three moved members who hadn't
-- signed in before 22 December start today. 21 December stops counting as missed for them, by a granted pardon, and the
-- app's own re-close cancels what the day asked for, their buddies' notes included, and keeps the streak they brought.
-- It uses none of their leave. Counts only. Run 2026-12-22-fresh-start-check.private.sql first: this one stops, and
-- changes nothing, unless it finds exactly three. It must run before tonight's lock, or today would count as blocked.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_day constant date := date '2026-12-21';
  v_since constant timestamptz := timestamptz '2026-12-21 23:45:00+00';
  v_who uuid[];
  v_user uuid;
  v_id uuid;
  v_status public.day_status;
  v_left integer;
begin
  select coalesce(array_agg(u.id order by u.id), '{}') into v_who
    from migration.id_map m
    join auth.users u on u.id = m.new_id
    join public.memberships ms on ms.space_id = v_space and ms.user_id = u.id and ms.status = 'active'
    join public.day_results r on r.space_id = v_space and r.user_id = u.id and r.day = v_day and r.status = 'missed' and r.tasks_done = 0
   where m.old_table = 'users'
     and (u.last_sign_in_at is null or u.last_sign_in_at >= v_since)
     and not exists (select 1 from auth.sessions s where s.user_id = u.id and s.created_at < v_since)
     and not exists (select 1 from public.task_days d where d.owner_id = u.id and d.synced_at < v_since)
     -- Someone taking a break is left as they are.
     and not exists (select 1 from public.pauses z where z.space_id = v_space and z.user_id = u.id and z.cancelled_at is null and z.end_day >= v_day + 1);
  if cardinality(v_who) <> 3 then raise exception 'expected 3 members, found %: nothing changed', cardinality(v_who); end if;

  foreach v_user in array v_who loop
    if private.member_date(v_space, v_user) <> v_day + 1 or private.rules_now() >= private.lock_at(v_space, v_user, v_day + 1) then
      raise exception 'only before the lock on 22 December: nothing changed';
    end if;
    perform private.lock_member_day(v_space, v_user, v_day);
    insert into public.pardon_requests (space_id, member_id, day, requested_by, status, decided_at)
    values (v_space, v_user, v_day, null, 'granted', now()) returning id into v_id;
    v_status := private.close_member_day(v_space, v_user, v_day);
    if v_status is distinct from 'pardoned' then raise exception 'closed as %: nothing changed', v_status; end if;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (v_space, null, 'pardon.granted', 'pardon_requests', v_id,
            jsonb_build_object('member', v_user, 'day', v_day, 'why', 'Owner''s decision, 22 Dec: moved members start on 22 December'));
  end loop;

  select count(*) into v_left from public.miss_items
   where space_id = v_space and member_id = any (v_who) and day = v_day and status in ('open', 'submitted', 'bailed_out');
  if v_left <> 0 then raise exception '% items still owed: nothing changed', v_left; end if;
  raise notice '21 December no longer counts as missed for % members, and nothing is owed for it', cardinality(v_who);
end $$;
commit;
