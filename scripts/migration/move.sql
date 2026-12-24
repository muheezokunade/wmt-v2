-- MG-03 (beta, 20 Dec) and the 1 Jan switch: the move on PRODUCTION, one member at a time.
-- Muheez runs it (docs/runbooks/migration-switch.md, "The beta: three families"); never a builder.
-- Counts only: no names, emails or ids, except step "emails", which writes a file on his machine.
--
--   psql "$PRODUCTION_DB_URL" -v step=emails -v families='Falah, Himmah, Sabr' -f scripts/migration/move.sql
--       writes users_to_move.csv (one column, email) in the current folder for create-accounts.mjs.
--       Keep it on the trusted machine; never commit, upload or paste it.
--   psql "$PRODUCTION_DB_URL" -v step=move -v cutover=YYYY-MM-DD -v families='Falah, Himmah, Sabr' -f scripts/migration/move.sql
--       the move (steps 1-11) for those families, with the cutover date.
--   29 Dec, everyone else with a running membership: -v families='' -v moved_before=2026-12-29 -v running_on=2026-12-29.
--
-- Every step is safe to run again (migration.id_map).
\set ON_ERROR_STOP on
set client_min_messages = warning;
\if :{?step}
\else
  \echo 'Give -v step=emails or -v step=move.'
  \quit
\endif
\ir scope.sql
select case when :'families' = '' then 'everyone' else :'families' end as moving,
       nullif(:'moved_before', '') as leaving_out_moved_before, nullif(:'running_on', '') as membership_running_after, count(*) as members from scope_old;

select :'step' = 'emails' as step_emails, :'step' = 'move' as step_move \gset
\if :step_emails
  \copy (select email from scope_old order by email) to 'users_to_move.csv' with (format csv, header)
  \echo 'Wrote users_to_move.csv (keep it on this machine). Next: create-accounts.mjs users_to_move.csv --confirm'
\elif :step_move
  \if :{?cutover}
  \else
    \echo 'Give -v cutover=YYYY-MM-DD (the day the old app stopped for these members).'
    \quit
  \endif
  select (:'cutover')::date as cutover \gset
  -- Every account must exist first, or that member's data stays behind (no_v2_account).
  select count(*) filter (where u.id is null) as without_v2_account,
         count(*) filter (where u.id is null) > 0 as missing_accounts
    from scope_old s left join auth.users u on lower(u.email) = lower(s.email) \gset
  \if :missing_accounts
    \echo 'Some members have no v2 account yet: run create-accounts.mjs first.'
    select :without_v2_account as without_v2_account;
    \quit
  \endif
  \echo 'Steps 1-5, 5b-9, 10-11, one member at a time:'
  \ir move-steps.sql
  -- Dec-58: on 1 Jan (moved_before given), the beta members' old-app payments since their move,
  -- and their paid-until moved on to match. Nothing else of theirs runs again.
  -- Only in a run of everyone: with families named, nobody outside them is touched.
  select :'moved_before' <> '' and :'families' = '' as beta_payments \gset
  \if :beta_payments
    \echo 'The beta members: old-app payments since their move (counts only):'
    select migration.rerun_beta_payments(:'moved_before') as beta_payments;
  \endif
  select count(*) as members_moved from scope_old s
    join migration.id_map m on m.old_table = 'users' and m.old_id = s.id::text;
  select kind, count(*) as items from migration.issues group by kind order by kind;
  \echo 'Next: compare (run-and-compare.sql from "Totals") and the media step.'
\else
  \echo 'step must be emails or move.'
\endif
