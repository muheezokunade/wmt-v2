-- ADMIN-DAY-WORDS undo (20270222997632), by itself. Staging first; production only with Muheez. Run it before ADMIN-FORM's undo
-- (20270222997590), which refuses while this is in. Nothing is stored by the update, so nothing is lost: the app reads the
-- one form again. A second run refuses ("found 0 times").
begin;

create function pg_temp.adw_unpatch(p_fn regprocedure, p_new text, p_old text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_new, ''))) / greatest(length(p_new), 1);
begin
  if v_n <> 1 then
    raise exception 'ADMIN-DAY-WORDS undo: % has changed (found % times): %', p_fn, v_n, left(p_new, 80);
  end if;
  execute replace(v_def, p_new, p_old);
end;
$$;

select pg_temp.adw_unpatch('public.missed_day_page(uuid, date, uuid)',
$n$  -- ADMIN-DAY-WORDS: her own MUST by its name, or the plain "under" where that holds too (private.admin_miss).
  v_miss := private.admin_miss(r);
  if v_miss ? 'under' then
    v_page := v_page || jsonb_build_object('reason', 'under');
  elsif v_miss is not null then
    v_page := (v_page - 'pct' - 'done' - 'total' - 'tasks') || jsonb_build_object('reason', 'compulsory') || v_miss;
  end if;$n$,
$o$  if private.compulsory_left(r) then
    v_page := (v_page - 'pct' - 'done' - 'total' - 'tasks') || jsonb_build_object('reason', 'compulsory');
  end if;$o$);

select pg_temp.adw_unpatch('public.missed_day_page(uuid, date, uuid)',
$n$  v_dp private.day_prayers;
  v_miss jsonb;               -- ADMIN-DAY-WORDS
begin$n$,
$o$  v_dp private.day_prayers;
begin$o$);

select pg_temp.adw_unpatch('public.missed_days_for_admin(uuid)',
$n$                 -- ADMIN-DAY-WORDS: w.x is null but for a compulsory miss; 'under' reads exactly as any day under the standard.
                 'pct', case when w.x is null or w.x ? 'under' then r.pct end,
                 'blocked', r.blocked,
                 'must_missed', case when w.x is null then r.must_missed when w.x ? 'under' then false end,
                 'reason', case when w.x is null then private.missed_reason(r) when w.x ? 'under' then 'under' else 'compulsory' end,$n$,
$o$                 'pct', case when private.compulsory_left(r) then null else r.pct end,   -- PRAYERS-APART
                 'blocked', r.blocked,
                 'must_missed', case when private.compulsory_left(r) then null else r.must_missed end,
                 'reason', case when private.compulsory_left(r) then 'compulsory' else private.missed_reason(r) end,$o$);

select pg_temp.adw_unpatch('public.missed_days_for_admin(uuid)',
$n$               from public.day_results r join public.profiles p on p.id = r.user_id
               cross join lateral (select private.admin_miss(r) as x offset 0) w   -- ADMIN-DAY-WORDS: once for each day
               -- MOVED-NOT-LATE: each$n$,
$o$               from public.day_results r join public.profiles p on p.id = r.user_id
               -- MOVED-NOT-LATE: each$o$);

select pg_temp.adw_unpatch('public.admin_day_pcts(uuid, uuid[], date[])',
$n$case when coalesce(private.admin_miss(r) ? 'under', true) then r.pct end   -- ADMIN-DAY-WORDS: as the list$n$,
$o$case when private.compulsory_left(r) then null else r.pct end$o$);

drop function private.admin_miss(public.day_results);
drop function pg_temp.adw_unpatch(regprocedure, text, text);

commit;
