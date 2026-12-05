-- Dec-45 follow-up (review of #111): a moved member's old-app belt is written as reached with
-- xp_at = 0, and G-06's trigger then issued its certificate as "Reached with 0 XP", which is wrong
-- on the certificate and on the public /verify page. A belt carried over from the old app now
-- says so; its date stays the old app's evaluation date.
create or replace function private.belt_certificate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.rank > 0 then
    perform private.issue_certificate(new.space_id, new.user_id, 'belt', new.belt, initcap(new.belt) || ' belt',
      case when new.xp_at = 0 then 'Reached in WMT before the new app'
           else format('Reached with %s XP', to_char(new.xp_at, 'FM999,999,990')) end,
      new.reached_at);
  end if;
  return null;
end;
$$;
revoke execute on function private.belt_certificate() from public, anon, authenticated;

-- Any already issued that way (none on production; staging only).
update public.certificates c set detail = 'Reached in WMT before the new app'
  from public.member_belts b
 where c.kind = 'belt' and c.subject = b.belt and c.user_id = b.user_id and c.space_id = b.space_id
   and b.xp_at = 0 and c.detail = 'Reached with 0 XP';
