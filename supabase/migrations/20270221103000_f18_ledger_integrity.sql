-- F-18: read-only consistency check; this migration does not schedule it.
create function private.ledger_integrity(p_space uuid)
returns jsonb language sql stable security definer set search_path=''
as $$
  with ledger as (
    select t.space_id,t.user_id,
      coalesce(sum(t.amount) filter(where t.kind='coin'),0) as coins,
      coalesce(sum(t.amount) filter(where t.kind='xp'),0) as xp,
      count(*) filter(where t.kind='coin') as coin_count,
      count(*) filter(where t.kind='xp') as xp_count
    from (
      select c.space_id,c.user_id,c.amount,'coin'::text as kind
        from public.coin_ledger c where p_space is null or c.space_id=p_space
      union all
      select x.space_id,x.user_id,x.amount,'xp'::text as kind
        from public.xp_ledger x where p_space is null or x.space_id=p_space
    ) t group by t.space_id,t.user_id
  ), counts as (
    select count(*) filter(where s.user_id is null) as missing_stats,
      count(*) filter(where coalesce(s.coins,0)<>coalesce(l.coins,0)) as coin_mismatches,
      count(*) filter(where coalesce(s.xp,0)<>coalesce(l.xp,0)) as xp_mismatches,
      count(*) filter(where coalesce(s.coins,0)<>0 and coalesce(l.coin_count,0)=0) as coin_without_ledger,
      count(*) filter(where coalesce(s.xp,0)<>0 and coalesce(l.xp_count,0)=0) as xp_without_ledger,
      count(*) filter(where s.coins<0) as negative_stats,
      count(*) filter(where l.coins<0) as negative_coin_ledger
    from (select * from public.member_stats m where p_space is null or m.space_id=p_space) s
    full join ledger l on l.space_id=s.space_id and l.user_id=s.user_id
  )
  select to_jsonb(c)||jsonb_build_object('ok',
    c.missing_stats=0 and c.coin_mismatches=0 and c.xp_mismatches=0
    and c.negative_stats=0 and c.negative_coin_ledger=0)
  from counts c;
$$;
revoke execute on function private.ledger_integrity(uuid) from public,anon,authenticated;

-- Reviewed cron/operator integrations can fetch only aggregate counts, without member identities.
create function public.read_ledger_integrity()
returns jsonb language sql stable security definer set search_path=''
as $$ select private.ledger_integrity(null); $$;
revoke execute on function public.read_ledger_integrity() from public,anon,authenticated;
grant execute on function public.read_ledger_integrity() to service_role;
