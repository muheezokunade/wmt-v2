-- EVENING (Reviewer, #830 25 Dec 06:11): the people for the evening of 30 December, on a local Supabase only.
-- psql -v emails="<comma-separated qa-eve-…@example.test>" -v registered=40 -f rehearsal/evening-setup.sql
-- Made-up members of WMT: a name, Lagos, adult, consent, an active membership, the first ten days done, a goal this month,
-- families of ten with buddies, and some already registered for Goal-Setting Night. Nothing here is real.
\set ON_ERROR_STOP on
begin;
select set_config('wmt.eve_emails', :'emails', true), set_config('wmt.eve_registered', :'registered', true);
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_month date := date_trunc('month', (now() at time zone 'Africa/Lagos')::date)::date;
  v_emails text[] := string_to_array(current_setting('wmt.eve_emails'), ',');
  v_registered int := current_setting('wmt.eve_registered')::int;
  v_user uuid;
  v_goal uuid;
  v_family uuid;
  i int := 0;
  e text;
begin
  if v_space is null then raise exception 'The WMT Space is missing'; end if;
  if exists (select 1 from unnest(v_emails) x where x !~ '^qa-eve-[0-9a-f]+@example\.test$') then raise exception 'Made-up addresses only'; end if;
  foreach e in array v_emails loop
    v_user := (select id from auth.users where email = e);
    if v_user is null then raise exception 'Not created yet'; end if;
    update public.profiles
       set first_name = 'Test ' || (i + 1), adult_confirmed_at = now(), time_zone = 'Africa/Lagos', family_visibility_at = now(),
           gender = case when i % 2 = 0 then 'sister' else 'brother' end
     where id = v_user;
    insert into public.memberships (space_id, user_id, role, status, family_visibility_at)
    values (v_space, v_user, 'member', 'active', now())
    on conflict (user_id, space_id) do update set status = 'active';
    insert into public.goals (space_id, owner_id, month, pillar, title, target_value, target_unit)
    values (v_space, v_user, v_month, 'faith', 'Pray on time', 150, 'prayers') returning id into v_goal;
    insert into public.tasks (space_id, owner_id, goal_id, title, anchor, at_time, must, effective_from) values
      (v_space, v_user, v_goal, 'Pray Fajr on time', 'at_time', '05:20', true, v_today - 20),
      (v_space, v_user, v_goal, 'Read 2 pages', 'after_fajr', null, false, v_today - 20),
      (v_space, v_user, v_goal, 'Walk', 'evening', null, false, v_today - 20);
    insert into public.onboarding (space_id, user_id, step, completed_at) values (v_space, v_user, 6, now())
      on conflict (space_id, user_id) do update set step = 6, completed_at = now();
    insert into public.covenant_acceptances (space_id, user_id, version) values (v_space, v_user, private.covenant_version()) on conflict do nothing;
    -- Families of ten (five sisters, five brothers), each with buddies of the same kind.
    if i % 10 = 0 then
      insert into public.buddy_families (space_id, name) values (v_space, 'Evening ' || (i / 10 + 1)) returning id into v_family;
    end if;
    insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values (v_space, v_family, v_user, v_today - 20);
    if i < v_registered then
      insert into public.event_registrations (event_key, first_name, email, whatsapp, reminder_ok, contact_ok)
      values ('goal-setting-night-2027', 'Test ' || (i + 1), e, '+2348100000000', true, false);
    end if;
    i := i + 1;
  end loop;
  -- Buddies: in each family, sisters with sisters and brothers with brothers, two by two.
  insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
  select v_space, x.family_id, least(x.user_id, x.next), greatest(x.user_id, x.next), 'buddy', v_today - 20
    from (select fm.family_id, fm.user_id, p.gender,
                 lead(fm.user_id) over (partition by fm.family_id, p.gender order by fm.user_id) as next,
                 row_number() over (partition by fm.family_id, p.gender order by fm.user_id) as n
            from public.buddy_family_members fm join public.profiles p on p.id = fm.user_id
           where fm.space_id = v_space and fm.user_id in (select id from auth.users where email = any (v_emails))) x
   where x.next is not null and x.n % 2 = 1;
end $$;
commit;
select count(*) as members from public.memberships m join auth.users u on u.id = m.user_id where u.email like 'qa-eve-%' and m.status = 'active';
