-- Read-only: what the coach has spent and what is left, in dollars to the nearest ten cents, with the people on its list
-- and its places. Counts and totals only. PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem.
-- A call still running, or whose cost isn't known, counts as the most it could be.
begin transaction read only;
set local statement_timeout = '30s';
select s.budget_period as pot_lasts, round(s.budget_micros / 1e6, 2) as pot, round(c.used / 1e6, 1) as used, round((s.budget_micros - c.used) / 1e6, 1) as "left",
       (select count(*) from private.coach_people) as people_on_the_list, s.max_members as places
  from private.coach_settings s,
       lateral (select coalesce(sum(coalesce(cost_micros, reserved_micros)), 0) as used from private.coach_calls
                 where s.budget_period = 'ever' or started_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC') c;
rollback;
