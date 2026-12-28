-- COME-BACK off: asleep again. From the next close nothing is brought back, and a streak that had come back drops to the
-- days since its miss (refresh_streak counts it the old way). Nothing paid is taken back. Counts and dates only.
\set ON_ERROR_STOP 1
update private.rule_dates set starts_at = timestamptz '2999-01-01 00:00+00' where rule = 'come_back';
select 'COME-BACK off: ' || count(*) || ' rule row asleep' from private.rule_dates where rule = 'come_back' and starts_at >= timestamptz '2999-01-01';
