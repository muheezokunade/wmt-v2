-- public.my_share_cards(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221785000_card02_share_cards.sql
--   20270222997560_story_apart.sql

CREATE OR REPLACE FUNCTION public.my_share_cards(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  u uuid := private.current_user_id();
  v_settings public.space_settings%rowtype;
  v_hidden boolean;
  v_today date;
  v_khatm jsonb;
  v_sunday date;
  v_family uuid;
  v_family_card jsonb;
  v_month date;
  v_giving jsonb;
begin
  if u is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_a_member' using errcode = '42501'; end if;
  v_hidden := coalesce((select worship_cards_hidden from public.profiles where id = u), false);
  if not public.feature_enabled('more_share_cards', p_space) then
    return jsonb_build_object('on', false, 'worship_hidden', v_hidden);
  end if;
  select * into v_settings from public.space_settings where space_id = p_space;
  v_today := private.member_date(p_space, u);

  -- Page 604 is passed when the running count crosses a multiple of 604; correcting a day moves it, as it should.
  if not v_hidden and private.can_use_quran(p_space) then
    with days as (
      select d.day, d.pages, st.start,
             st.start - 1 + sum(d.pages) over (order by d.day) as read_to
        from public.quran_reading_days d,
             (select coalesce((select start_page from public.quran_profiles where space_id = p_space and user_id = u), 1) as start) st
       where d.space_id = p_space and d.user_id = u and d.day <= v_today and d.pages > 0
    ), done as (
      select day, read_to / 604 as khatm, start from days where read_to / 604 > (read_to - pages) / 604 order by day desc limit 1
    )
    select jsonb_build_object('finished_on', done.day,
             -- How long it took, only when her log has the whole of it: not when she began part-way through.
             'days', case when done.khatm > 1 or done.start = 1 then
                       done.day - (select min(d.day) from days d where d.read_to > (done.khatm - 1) * 604) + 1 end)
      into v_khatm from done where done.day >= v_today - 13;
  end if;

  v_family := private.current_family(u, p_space);
  v_sunday := v_today - extract(isodow from v_today)::integer;
  if v_family is not null and v_today - v_sunday >= 2 then
    with people as (
      select fm.user_id, split_part(btrim(p.first_name), ' ', 1) as name
        from public.buddy_family_members fm
        join public.profiles p on p.id = fm.user_id
        join public.memberships m on m.space_id = p_space and m.user_id = fm.user_id
       where fm.family_id = v_family and fm.joined_on <= v_sunday and (fm.left_on is null or fm.left_on > v_today)
         and m.status = 'active' and m.family_visibility_at is not null
    ), counted as (
      select p.user_id, p.name, r.pct
        from people p
        join public.day_results r on r.space_id = p_space and r.user_id = p.user_id
       where r.day between v_sunday - 6 and v_sunday and r.status in ('perfect', 'met', 'missed')
         and not private.compulsory_left(r)   -- PRAYERS-APART
    )
    select jsonb_build_object('name', f.name, 'from', v_sunday - 6, 'to', v_sunday,
             'target', case when private.prayers_apart_on(p_space, v_sunday) then coalesce(v_settings.daily_standard_pct, 80) else 80 end,
             'pct', t.pct, 'people', t.people,
             'names', (select jsonb_agg(n.name order by n.user_id <> u, n.name)
                         from (select distinct user_id, name from counted where name <> '') n))
      into v_family_card
      from public.buddy_families f,
           (select floor(avg(pct))::integer as pct, count(distinct user_id)::integer as people from counted) t
     where f.id = v_family and t.people >= 2
       and t.pct >= case when private.prayers_apart_on(p_space, v_sunday) then coalesce(v_settings.daily_standard_pct, 80) else 80 end;
  end if;

  if coalesce(v_settings.module_money, false) then
    v_month := date_trunc('month', (private.rules_now() at time zone v_settings.default_time_zone)::timestamp)::date;
    select jsonb_build_object('month', g.month, 'total_kobo', g.total::text, 'givers', g.givers) into v_giving
      from (select date_trunc('month', coalesce(i.submitted_at, i.confirmed_at) at time zone v_settings.default_time_zone)::date as month,
                   sum(i.amount_kobo) as total, count(distinct i.owner_id) as givers
              from public.miss_items i
             where i.space_id = p_space and i.kind = 'donation' and i.status = 'confirmed'
               and coalesce(i.submitted_at, i.confirmed_at) >= ((v_month - interval '1 month') at time zone v_settings.default_time_zone)
             group by 1) g
     where g.givers >= 3 and g.month <= v_month
     order by g.month desc
     limit 1;
  end if;

  return jsonb_build_object('on', true, 'worship_hidden', v_hidden,
    'khatm', v_khatm,
    'family', v_family_card, 'giving', v_giving);
end;
$function$;
