-- HIDE-ALL (#27, 23 Dec): someone who posts hundreds of times can be stopped, but each post had to be hidden by hand. An owner
-- or admin can now hide everything one person posted in the last 24 hours, and undo exactly that set.
--   * Posts and comments, a family's own posts and anonymous ones too. Never the family chat.
--   * Hidden, never deleted, with one audit line for each: who, what and when. The lines of one press share details.set.
--   * Only for a flood: under 10 posts and comments in the 24 hours the count says nothing and hiding is refused, the same as for
--     someone who posted nothing. Otherwise "1 post" on a member's page would give away who wrote an anonymous one.
--   * Undo brings back only what that press hid. Something hidden before it, or shown and hidden again since, stays as it is.

-- What there is to hide, and every set that is still hidden. It never says how many were anonymous.
create function private.flood(p_space uuid,p_user uuid,out posts bigint,out comments bigint)
language sql stable security definer set search_path = '' as $$
  select case when a+b>=10 then a else 0 end,case when a+b>=10 then b else 0 end from (select
    (select count(*) from public.community_posts where space_id=p_space and author_id=p_user and hidden_at is null and created_at>now()-interval '24 hours') as a,
    (select count(*) from public.community_replies r join public.community_posts p on p.id=r.post_id
      where p.space_id=p_space and r.author_id=p_user and r.hidden_at is null and r.created_at>now()-interval '24 hours') as b) x
$$;

create function public.recent_posts(p_space uuid,p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_flood record;
begin
  if not private.has_role(p_space,'{owner,admin}') then raise exception 'not_allowed' using errcode='42501'; end if;
  select * into v_flood from private.flood(p_space,p_user);
  return jsonb_build_object('posts',v_flood.posts,'comments',v_flood.comments,
    'sets',coalesce((select jsonb_agg(to_jsonb(x) order by hidden_at desc,id) from (
      select l.details->>'set' as id,l.created_at as hidden_at,count(p.id) as posts,count(r.id) as comments
      from public.audit_log l
      left join public.community_posts p on l.target_table='community_posts' and p.id=l.target_id and p.author_id=p_user and p.hidden_at=l.created_at
      left join public.community_replies r on l.target_table='community_replies' and r.id=l.target_id and r.author_id=p_user and r.hidden_at=l.created_at
      where l.space_id=p_space and l.created_at>now()-interval '30 days' and l.details ? 'set'
        and l.action in ('community.post_hidden','community.comment_hidden') and (p.id is not null or r.id is not null)
      group by 1,2) x),'[]'::jsonb));
end $$;

create function public.hide_recent_posts(p_space uuid,p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := private.current_user_id(); v_set uuid := gen_random_uuid();
begin
  if not private.has_role(p_space,'{owner,admin}') then raise exception 'not_allowed' using errcode='42501'; end if;
  if p_user=u then raise exception 'yourself' using errcode='42501'; end if;
  if (select posts+comments from private.flood(p_space,p_user))=0 then raise exception 'too_few' using errcode='22023'; end if;
  with gone as (
    update public.community_posts set hidden_at=now()
      where space_id=p_space and author_id=p_user and hidden_at is null and created_at>now()-interval '24 hours' returning id
  ), settled as (
    update public.community_reports r set reviewed_at=now() from gone where r.post_id=gone.id and r.reviewed_at is null
  ) insert into public.audit_log(space_id,actor_id,action,target_table,target_id,details)
    select p_space,u,'community.post_hidden','community_posts',id,jsonb_build_object('set',v_set) from gone;
  with gone as (
    update public.community_replies r set hidden_at=now() from public.community_posts p
      where p.id=r.post_id and p.space_id=p_space and r.author_id=p_user and r.hidden_at is null and r.created_at>now()-interval '24 hours' returning r.id
  ) insert into public.audit_log(space_id,actor_id,action,target_table,target_id,details)
    select p_space,u,'community.comment_hidden','community_replies',id,jsonb_build_object('set',v_set) from gone;
end $$;

create function public.show_recent_posts(p_space uuid,p_user uuid,p_set uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := private.current_user_id(); v_ids uuid[]; v_at timestamptz;
begin
  if not private.has_role(p_space,'{owner,admin}') then raise exception 'not_allowed' using errcode='42501'; end if;
  -- As for one post: nobody brings back their own.
  if p_user=u then raise exception 'yourself' using errcode='42501'; end if;
  -- One press has one time, so what still has that time was not touched since.
  select array_agg(target_id),max(created_at) into v_ids,v_at from public.audit_log
    where space_id=p_space and action in ('community.post_hidden','community.comment_hidden') and details->>'set'=p_set::text;
  -- The reports that hiding them settled wait again.
  update public.community_reports r set reviewed_at=null from public.community_posts p
    where p.id=any(v_ids) and p.space_id=p_space and p.author_id=p_user and p.hidden_at=v_at and r.post_id=p.id and r.reviewed_at=v_at;
  with back as (
    update public.community_posts set hidden_at=null where id=any(v_ids) and space_id=p_space and author_id=p_user and hidden_at=v_at returning id
  ) insert into public.audit_log(space_id,actor_id,action,target_table,target_id,details)
    select p_space,u,'community.post_shown','community_posts',id,jsonb_build_object('set',p_set) from back;
  with back as (
    update public.community_replies set hidden_at=null where id=any(v_ids) and author_id=p_user and hidden_at=v_at returning id
  ) insert into public.audit_log(space_id,actor_id,action,target_table,target_id,details)
    select p_space,u,'community.comment_shown','community_replies',id,jsonb_build_object('set',p_set) from back;
end $$;

revoke execute on function private.flood(uuid,uuid),public.recent_posts(uuid,uuid),public.hide_recent_posts(uuid,uuid),public.show_recent_posts(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.recent_posts(uuid,uuid),public.hide_recent_posts(uuid,uuid),public.show_recent_posts(uuid,uuid,uuid) to authenticated;

-- The queue's list of what was hidden shows 50. What was hidden one at a time comes first, so 300 at once can't push it off.
-- An anonymous one comes without its name: showing it again doesn't need to say who wrote it.
create or replace function public.hidden_messages(p_space uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare u uuid := private.current_user_id();
begin
  if not private.has_role(p_space,'{owner,admin,moderator}') then raise exception 'moderator_required' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('what',x.what,'id',x.id,'body',x.body,'author',case when x.anonymous then null else coalesce(a.first_name,'Member') end,'anonymous',x.anonymous,
      'family',(select name from public.buddy_families where id=x.family_id and x.what='family'),'hidden_at',x.hidden_at,
      'can_show',x.author_id<>u or exists (select 1 from public.audit_log l where l.target_id=x.id and l.action=x.name||'_hidden' and l.actor_id=u and l.created_at>=x.hidden_at))
      order by x.hidden_at desc,x.id)
    from (
      select * from (
        select 'post' as what,'community.post' as name,p.id,p.body,p.author_id,p.anonymous,p.family_id,p.hidden_at,
          exists (select 1 from public.community_reports q where q.post_id=p.id) as reported from public.community_posts p where p.space_id=p_space
        union all
        select 'comment','community.comment',r.id,r.body,r.author_id,p.anonymous and p.author_id=r.author_id,p.family_id,r.hidden_at,
          exists (select 1 from public.community_reports q where q.post_id=p.id)
          from public.community_replies r join public.community_posts p on p.id=r.post_id where p.space_id=p_space
        union all
        select 'family','family.message',m.id,m.body,m.author_id,false,m.family_id,m.hidden_at,
          exists (select 1 from public.family_reports q where q.message_id=m.id) from public.family_posts m where m.space_id=p_space
      ) every_one
      where hidden_at>now()-interval '30 days' and private.may_hide(p_space,family_id,reported)
      order by exists (select 1 from public.audit_log l where l.target_id=every_one.id and l.created_at=every_one.hidden_at and l.details ? 'set'),
        hidden_at desc,id limit 50
    ) x join public.profiles a on a.id=x.author_id),'[]'::jsonb);
end $$;
