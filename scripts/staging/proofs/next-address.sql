-- Staging proofs: the next free qa-proof+N@example.test address (N counts up; nothing is reused).
select 'qa-proof+' || (coalesce(max(substring(email from '^qa-proof\+(\d+)@')::int), 0) + 1) || '@example.test'
  from auth.users where email ~ '^qa-proof\+\d+@example\.test$';
