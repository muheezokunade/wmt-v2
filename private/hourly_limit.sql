-- private.hourly_limit()
-- Can run it: only other database functions
-- Trigger: b_hourly_limit on community_posts, b_hourly_limit on community_replies, b_hourly_limit on family_posts
-- Migrations that create or patch it:
--   20270222500000_hourly_limit.sql

CREATE OR REPLACE FUNCTION private.hourly_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  u uuid := private.current_user_id();
  v_space uuid;
  n integer;
begin
  if u is null or new.author_id is distinct from u then return new; end if;
  if tg_table_name = 'community_replies' then
    select space_id into v_space from public.community_posts where id = new.post_id;
  else
    v_space := new.space_id;
  end if;
  if exists (select 1 from public.memberships where space_id = v_space and user_id = u and status = 'active' and role in ('owner', 'admin', 'moderator')) then
    return new;
  end if;
  -- Many at the same moment are counted one after another.
  perform pg_advisory_xact_lock(hashtextextended(tg_table_name || v_space || u, 0));
  if tg_table_name = 'community_posts' then
    if exists (select 1 from public.community_posts where id = new.id) then return new; end if;
    select count(*) into n from public.community_posts where author_id = u and space_id = v_space and created_at > now() - interval '1 hour';
  elsif tg_table_name = 'community_replies' then
    if exists (select 1 from public.community_replies where id = new.id) then return new; end if;
    select count(*) into n from public.community_replies r join public.community_posts p on p.id = r.post_id
      where r.author_id = u and r.created_at > now() - interval '1 hour' and p.space_id = v_space;
  else
    select count(*) into n from public.family_posts where family_id = new.family_id and author_id = u and created_at > now() - interval '1 hour';
  end if;
  if n >= (case tg_table_name when 'community_posts' then 20 else 60 end) then
    raise exception 'too_many' using errcode = 'P0001';
  end if;
  return new;
end $function$;
