-- G-03 (Builder (Claude 3), #27, 12 Dec), read-only: a STAGING member's XP and coins rebuilt from
-- the append-only ledgers, against the balances stored in member_stats (tracker Done when:
-- "Balances rebuild exactly from ledgers; caps hold under rapid tapping; no award fires twice").
--   psql -v first_name=<who> -f ...       Changes nothing (rolled back).
\set ON_ERROR_STOP on
begin;
\ir pick-member.sql

create temp table rebuilt on commit drop as
select t.user_id, t.space_id,
       coalesce(s.coins, 0) as stored_coins,
       coalesce((select sum(amount) from public.coin_ledger c where c.space_id = t.space_id and c.user_id = t.user_id), 0)::bigint as ledger_coins,
       (select count(*) from public.coin_ledger c where c.space_id = t.space_id and c.user_id = t.user_id) as coin_rows,
       coalesce(s.xp, 0) as stored_xp,
       coalesce((select sum(amount) from public.xp_ledger x where x.space_id = t.space_id and x.user_id = t.user_id), 0)::bigint as ledger_xp,
       (select count(*) from public.xp_ledger x where x.space_id = t.space_id and x.user_id = t.user_id) as xp_rows,
       s.user_id is not null as has_stats_row
  from target t
  left join public.member_stats s on s.space_id = t.space_id and s.user_id = t.user_id;

\echo 'Balances: stored (member_stats) and rebuilt from the ledgers'
select stored_coins, ledger_coins, coin_rows, stored_coins = ledger_coins as coins_match,
       stored_xp, ledger_xp, xp_rows, stored_xp = ledger_xp as xp_match
  from rebuilt;

\echo 'Daily cap (DEC-13): days where capped XP passed the cap (must be 0)'
select count(*) as days_over_cap
  from (select x.day, sum(x.amount) as capped_xp
          from target t join public.xp_ledger x on x.space_id = t.space_id and x.user_id = t.user_id
         where x.amount > 0 and private.reward_capped(x.space_id, x.reason)
         group by x.day
        having sum(x.amount) > private.reward_xp((select space_id from target), 'daily_cap_other')) d;

\echo 'No award twice: ledger keys used more than once (must be 0)'
select (select count(*) from (select key from public.xp_ledger x join target t on x.space_id = t.space_id and x.user_id = t.user_id
                               group by key having count(*) > 1) k) as xp_keys_twice,
       (select count(*) from (select key from public.coin_ledger c join target t on c.space_id = t.space_id and c.user_id = t.user_id
                               group by key having count(*) > 1) k) as coin_keys_twice;

\echo 'The whole WMT Space: members whose balances differ from their ledgers (must be 0)'
select count(*) as members_drifting from private.stats_drift() d where d.space_id = (select space_id from target);

select (stored_coins = ledger_coins and stored_xp = ledger_xp) as all_match from rebuilt \gset
\if :all_match
  \echo 'MATCH: the stored balances equal the ledgers.'
\else
  \echo 'MISMATCH: the stored balances differ from the ledgers (see above).'
\endif
rollback;
