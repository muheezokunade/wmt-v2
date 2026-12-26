-- Which of the app's switches are on (Reviewer, 26 Dec, for the finishing plan). Reads only: names of switches and on/off.
begin transaction read only;
select key, enabled from public.platform_flags order by enabled desc, key;
select count(*) as switches_set_for_one_group from public.feature_flags;
rollback;
