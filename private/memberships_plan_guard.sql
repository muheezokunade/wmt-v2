-- private.memberships_plan_guard()
-- Can run it: only other database functions
-- Trigger: memberships_plan_guard on memberships
-- Migrations that create or patch it:
--   20270221460000_mt04_platform_plans.sql

CREATE OR REPLACE FUNCTION private.memberships_plan_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  l record;
  v_joins boolean := new.status = 'active' and (tg_op = 'INSERT' or old.status <> 'active');
  v_admin boolean := new.status = 'active' and new.role = 'admin' and (tg_op = 'INSERT' or old.status <> 'active' or old.role <> 'admin');
begin
  if not v_joins and not v_admin then return new; end if;
  select * into l from private.space_limits(new.space_id);
  if not found then return new; end if;
  -- One at a time per Space, so two people can't both take the last place.
  perform pg_advisory_xact_lock(hashtextextended('mt04_places:' || new.space_id::text, 0));
  if v_joins and l.ended then
    raise exception 'space_plan_ended' using errcode = 'P0001';
  end if;
  if v_joins and l.max_members is not null
     and (select count(*) from public.memberships where space_id = new.space_id and status = 'active' and id <> new.id) >= l.max_members then
    raise exception 'space_full' using errcode = 'P0001';
  end if;
  if v_admin and l.max_admins is not null
     and (select count(*) from public.memberships where space_id = new.space_id and status = 'active' and role = 'admin' and id <> new.id) >= l.max_admins then
    raise exception 'space_admins_full' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;
