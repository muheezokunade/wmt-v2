-- public.react_community_post(p_post uuid, p_on boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270127092000_community_feed.sql

CREATE OR REPLACE FUNCTION public.react_community_post(p_post uuid, p_on boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  p public.community_posts := private.require_community_post(p_post);
  u uuid := private.current_user_id();
  today date := private.member_date(p.space_id,u);
  day_key date := case when p.kind='dua' then today else date '2000-01-01' end;
  task uuid;
begin
  if p.kind='announcement' then return; end if;
  if p_on then
    insert into public.community_reactions(post_id,user_id,reaction_day) values (p.id,u,day_key) on conflict do nothing;
    if found and p.kind='deeds' then
      if private.rules_now() >= private.lock_at(p.space_id,u,today) then raise exception 'day_locked' using errcode='22023'; end if;
      insert into public.tasks(space_id,owner_id,title,effective_from,effective_to,one_off)
      values (p.space_id,u,left(p.body,120),today,today,true) returning id into task;
      update public.community_reactions set task_id=task where post_id=p.id and user_id=u and reaction_day=day_key;
    end if;
  elsif p.kind<>'deeds' then
    delete from public.community_reactions where post_id=p.id and user_id=u and reaction_day=day_key;
  end if;
end $function$;
