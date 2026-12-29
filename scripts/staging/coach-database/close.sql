-- COACH, staging only: after a walk, the coach as its real update left it: the flags and the calls off, $15 ever, 35 members, and
-- no walk member on the list. Run by run.sh, in one transaction: by the walk itself, or by hand when a walk died half way. What
-- was spent stays counted (private.coach_calls). A second run changes nothing.
set local lock_timeout = '5s';
select to_regclass('private.coach_settings') is not null as here \gset
\if :here
\else
  \echo 'The coach''s tables aren''t on staging: nothing to close.'
  do $$ begin raise exception 'The coach''s tables aren''t here' using errcode = '42P01'; end $$;
\endif
update private.coach_settings set calls_on = default, budget_micros = default, budget_period = default, max_members = default;
update public.platform_flags set enabled = false, updated_at = now() where key in ('coach', 'coach_report') and enabled;
delete from private.coach_people p using auth.users u where u.id = p.user_id and u.email ~ '^qa-coach\+\d+[a-z]\d*@example\.test$';
select 'The coach is closed on staging: calls ' || case when s.calls_on then 'ON' else 'off' end || ', flag ' || case when exists (select 1 from public.platform_flags r where r.key = 'coach_report' and r.enabled) or f.enabled then 'ON' else 'off' end
       || ', pot $' || s.budget_micros / 1000000 || ' ' || s.budget_period || ', ' || s.max_members || ' members. On the list: ' || (select count(*) from private.coach_people) || '.'
  from private.coach_settings s, public.platform_flags f where f.key = 'coach';
select 'Spent on staging so far: $' || to_char(coalesce(sum(coalesce(cost_micros, reserved_micros)), 0) / 1e6, 'FM990.00') || ', in ' || count(*) || ' calls.' from private.coach_calls;
