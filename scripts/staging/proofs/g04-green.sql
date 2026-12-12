-- G-04 (Builder (Claude 3), #27, 12 Dec): moves a STAGING qa-proof test member just past 4,000 XP so
-- the Green belt promotion can be seen (tracker: "A member crossing 4,000 XP is promoted to Green at
-- once"). One XP ledger row (reason staging_proof), through the same gate and triggers as any award:
-- member_stats, then promote_belts, then the belt certificate. The ledger is append-only, so this is
-- for qa-proof test members only. Audited.   psql -v first_name=<who> -f ...
\set ON_ERROR_STOP on
begin;
\ir pick-member.sql
select email ~ '^qa-proof\+\d+@example\.test$' as is_proof,
       coalesce((select xp from public.member_stats s where s.space_id = t.space_id and s.user_id = t.user_id), 0) as xp_before
  from target t \gset
\if :is_proof
\else
  do $$ begin raise exception 'Only qa-proof test members get proof XP (the ledger is append-only). Make one with d11-new-member.'; end $$;
\endif
select :xp_before >= 4000 as already_green \gset
\if :already_green
  do $$ begin raise exception 'They already have 4,000 XP or more: make a fresh test member with d11-new-member.'; end $$;
\endif

insert into public.xp_ledger (space_id, user_id, amount, reason, key)
select space_id, user_id, 4001 - :xp_before, 'staging_proof', 'staging-proof:g04-green:' || to_char(now(), 'YYYYMMDDHH24MISS')
  from target;

select coalesce((select xp from public.member_stats s where s.space_id = t.space_id and s.user_id = t.user_id), 0) as xp_after
  from target t \gset
select :xp_after >= 4000 as crossed \gset
\if :crossed
\else
  do $$ begin raise exception 'The XP gate held the award back (something is overdue, or the membership is blocked): nothing changed.'; end $$;
\endif

insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
select space_id, null, 'staging_proofs.g04_green', 'xp_ledger', user_id,
       jsonb_build_object('by', 'staging-proofs', 'staging_only', true, 'xp_before', :xp_before, 'xp_after', :xp_after)
  from target;

\echo 'Their belts now (the newest not yet seen shows as the celebration on Today):'
select b.belt, b.xp_at, (b.reached_at at time zone 'Africa/Lagos') as reached_lagos, b.seen_at is null as celebration_waiting
  from public.member_belts b join target t on b.space_id = t.space_id and b.user_id = t.user_id
 order by b.rank;
\echo 'Belt certificates (G-06), with the code for /verify/:'
select c.title, c.code
  from public.certificates c join target t on c.space_id = t.space_id and c.user_id = t.user_id
 where c.kind = 'belt' order by c.issued_at;
commit;
