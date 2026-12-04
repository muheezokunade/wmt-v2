-- G-13: the month review and recap (07 C7 step 3, C14; DEC-11). Done when: month-end shows the
-- recap within an hour of the last day closing.
--
-- month_recap(space, month): the member's month: days on track of days that counted, perfect
-- days, each goal's progress against its target (each tick adding its action's amount, Dec-41)
-- with HIT at 80% or more (DEC-11), and their saved review. ready once the month's last day has
-- closed (the day engine closes days every 15 minutes, so within the hour).
-- save_month_review: three questions; done on time (by the end of the 3rd of the next month)
-- earns the month-review XP once (G-03 reward_rules: 50 to start).

create table public.month_reviews (
  space_id    uuid not null references public.spaces (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  month       date not null check (extract(day from month) = 1),
  worked      text check (char_length(worked) <= 1000),
  fell_short  text check (char_length(fell_short) <= 1000),
  change      text check (char_length(change) <= 1000),
  saved_at    timestamptz not null default now(),
  primary key (space_id, user_id, month)
);
alter table public.month_reviews enable row level security;
revoke all on public.month_reviews from public, anon, authenticated;
grant select on public.month_reviews to authenticated;
-- Private, like the journal: only the member.
create policy month_reviews_select on public.month_reviews for select to authenticated
  using (user_id = (select private.current_user_id()));

create function public.month_recap(p_space uuid, p_month date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_month date := date_trunc('month', p_month)::date;
  v_last date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'month', v_month,
    'ready', exists (select 1 from public.day_results r where r.space_id = p_space and r.user_id = v_user and r.day = v_last)
             or private.rules_now() >= private.lock_at(p_space, v_user, v_last) + interval '1 hour',
    'days_on_track', (select count(*) from public.day_results r where r.space_id = p_space and r.user_id = v_user
                       and r.day between v_month and v_last and r.status in ('met', 'perfect')),
    'days_counted', (select count(*) from public.day_results r where r.space_id = p_space and r.user_id = v_user
                      and r.day between v_month and v_last and r.status in ('met', 'perfect', 'missed')),
    'perfect_days', (select count(*) from public.day_results r where r.space_id = p_space and r.user_id = v_user
                      and r.day between v_month and v_last and r.status = 'perfect'),
    'goals', coalesce((
      select jsonb_agg(jsonb_build_object('id', g.id, 'title', g.title, 'pillar', g.pillar, 'target', g.target_value,
                                          'unit', g.target_unit, 'progress', coalesce(p.ticks, 0),
                                          'pct', least(100, floor(coalesce(p.ticks, 0) * 100.0 / g.target_value))::int,
                                          'hit', coalesce(p.ticks, 0) * 100 >= 80 * g.target_value)
                       order by g.position)
        from public.goals g
        left join public.my_goal_progress(p_space, v_month) p on p.goal_id = g.id
       where g.space_id = p_space and g.owner_id = v_user and g.month = v_month
         and (g.dropped_from is null or g.dropped_from > v_month)), '[]'::jsonb),
    'review', (select jsonb_build_object('worked', r.worked, 'fell_short', r.fell_short, 'change', r.change, 'saved_at', r.saved_at)
                 from public.month_reviews r where r.space_id = p_space and r.user_id = v_user and r.month = v_month)
  );
end;
$$;

create function public.save_month_review(p_space uuid, p_month date, p_worked text, p_fell_short text, p_change text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_month date := date_trunc('month', p_month)::date;
  v_today date;
  v_on_time boolean;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  v_today := private.member_date(p_space, v_user);
  -- From the last 3 days of the month; on time until the end of the 3rd of the next.
  if v_today < (v_month + interval '1 month - 3 days')::date then raise exception 'too_early' using errcode = 'P0001'; end if;
  v_on_time := v_today <= (v_month + interval '1 month + 2 days')::date;
  insert into public.month_reviews (space_id, user_id, month, worked, fell_short, change, saved_at)
  values (p_space, v_user, v_month, nullif(left(btrim(p_worked), 1000), ''), nullif(left(btrim(p_fell_short), 1000), ''),
          nullif(left(btrim(p_change), 1000), ''), private.rules_now())
  on conflict (space_id, user_id, month) do update
    set worked = excluded.worked, fell_short = excluded.fell_short, change = excluded.change, saved_at = excluded.saved_at;
  if v_on_time then
    perform private.award_xp(p_space, v_user, 'month_review', 'month-review:' || v_month, v_today);
  end if;
  return v_on_time;
end;
$$;

revoke execute on function public.month_recap(uuid, date), public.save_month_review(uuid, date, text, text, text) from public, anon;
grant execute on function public.month_recap(uuid, date), public.save_month_review(uuid, date, text, text, text) to authenticated;
