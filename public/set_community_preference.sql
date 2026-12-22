-- public.set_community_preference(p_post uuid, p_preference text, p_on boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270127092000_community_feed.sql

CREATE OR REPLACE FUNCTION public.set_community_preference(p_post uuid, p_preference text, p_on boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p public.community_posts := private.require_community_post(p_post); u uuid := private.current_user_id();
begin
  if p.anonymous or p.author_id=u or p_preference is null or p_preference not in ('mute','follow') then
    raise exception 'preference_unavailable' using errcode='22023';
  end if;
  insert into public.community_preferences(space_id,user_id,author_id,muted,followed)
  values (p.space_id,u,p.author_id,p_preference='mute' and p_on,p_preference='follow' and p_on)
  on conflict (space_id,user_id,author_id) do update set
    muted=case when p_preference='mute' then excluded.muted else community_preferences.muted end,
    followed=case when p_preference='follow' then excluded.followed else community_preferences.followed end;
end $function$;
