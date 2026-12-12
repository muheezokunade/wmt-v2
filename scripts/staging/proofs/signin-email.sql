-- Staging proofs: the qa-proof test account named by first_name, for a new sign-in code.
-- Prints its address only if it's a qa-proof test address; refuses anyone else.
\set ON_ERROR_STOP on
begin;
\ir pick-member.sql
select email ~ '^qa-proof\+\d+@example\.test$' as is_proof from target \gset
\if :is_proof
  select email from target;
\else
  do $$ begin raise exception 'Sign-in codes are only for qa-proof test accounts.'; end $$;
\endif
rollback;
