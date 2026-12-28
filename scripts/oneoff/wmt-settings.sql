-- Read-only (Reviewer, 28 Dec): the WMT group's own rules on production, before the prayers' rule is rehearsed: is the MUST rule
-- on, the daily standard, the lock, what a missed day asks for, and the rest of its row. One group's settings; no member, no name.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
select k.key as setting, k.value as value
  from public.space_settings ss join public.spaces s on s.id = ss.space_id
 cross join lateral jsonb_each_text(to_jsonb(ss) - 'space_id') k
 where s.slug = 'wmt' order by 1;
rollback;
