-- HIDE (the Reviewer, 23 Dec): a comment and a family message can be taken down, as a post can. Nothing is deleted.
--
--   * Owners, admins and moderators can hide a post or a comment, and show it again.
--   * Families are private: a moderator can hide a family message, or a post or comment only a family sees, only once
--     somebody has reported it. Members of the family can now report a message.
--   * The author still sees it, and that it was hidden. Nobody else does. A reply to a hidden comment stays.
--   * The queue shows each person's latest report before anyone's second, so one person can't bury the rest. Reporting again
--     what somebody already decided to keep says so, instead of being dropped.
--   * Hiding and showing again each leave a line in audit_log.
-- No row is changed here.
alter table public.community_replies add column hidden_at timestamptz;
alter table public.family_posts add column hidden_at timestamptz;

create table public.family_reports (
  message_id uuid not null references public.family_posts(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 2 and 500),
  reported_at timestamptz not null default now(),
  reviewed_at timestamptz,
  primary key (message_id,reporter_id)
);
create index family_reports_reporter on public.family_reports(reporter_id);
alter table public.family_reports enable row level security;
revoke all on public.family_reports from public,anon,authenticated;

create function private.may_hide(p_space uuid,p_family uuid,p_reported boolean)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_role(p_space,'{owner,admin}')
    or (private.has_role(p_space,'{moderator}') and (p_family is null or p_reported))
$$;

create function public.report_family_message(p_message uuid,p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.family_posts;
begin
  select * into m from public.family_posts where id=p_message and kind='text' and hidden_at is null;
  if m.id is null or m.author_id=private.current_user_id() or not coalesce(private.is_family_member(m.family_id),false) then
    raise exception 'message_unavailable' using errcode='42501';
  end if;
  if exists (select 1 from public.family_reports where message_id=m.id and reporter_id=private.current_user_id() and reviewed_at is not null) then
    raise exception 'already_reviewed' using errcode='22023';
  end if;
  insert into public.family_reports(message_id,reporter_id,reason)
  values (m.id,private.current_user_id(),btrim(p_reason)) on conflict do nothing;
end $$;

create or replace function public.report_community_post(p_post uuid,p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare p public.community_posts := private.require_community_post(p_post);
begin
  if exists (select 1 from public.community_reports where post_id=p.id and reporter_id=private.current_user_id() and reviewed_at is not null) then
    raise exception 'already_reviewed' using errcode='22023';
  end if;
  insert into public.community_reports(post_id,reporter_id,reason)
  values (p.id,private.current_user_id(),btrim(p_reason)) on conflict do nothing;
end $$;

-- p_what: post, comment or family. p_do: hide, show (undo a hide) or keep (looked at the reports, leaves it up).
create function public.moderate_message(p_what text,p_id uuid,p_do text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  s uuid; f uuid; a uuid; h timestamptz; reported boolean; v_table text; v_name text;
begin
  if p_what is null or p_what not in ('post','comment','family') or p_do is null or p_do not in ('hide','show','keep') then
    raise exception 'invalid_action' using errcode='22023';
  end if;
  if p_what='post' then
    select space_id,family_id,author_id,hidden_at into s,f,a,h from public.community_posts where id=p_id for update;
    reported := exists (select 1 from public.community_reports where post_id=p_id);
    v_table := 'community_posts'; v_name := 'community.post';
  elsif p_what='comment' then
    select p.space_id,p.family_id,r.author_id,r.hidden_at,exists (select 1 from public.community_reports q where q.post_id=p.id)
      into s,f,a,h,reported from public.community_replies r join public.community_posts p on p.id=r.post_id where r.id=p_id for update of r;
    v_table := 'community_replies'; v_name := 'community.comment';
  else
    select space_id,family_id,author_id,hidden_at into s,f,a,h from public.family_posts where id=p_id and kind='text' for update;
    reported := exists (select 1 from public.family_reports where message_id=p_id);
    v_table := 'family_posts'; v_name := 'family.message';
  end if;
  if s is null or not private.may_hide(s,f,reported) then raise exception 'moderator_required' using errcode='42501'; end if;

  -- Nor does anyone settle a report about their own.
  if p_do='keep' and a=u then raise exception 'own_message' using errcode='42501'; end if;

  if p_do='show' then
    if h is null then return; end if;
    -- Somebody whose own message was hidden can't bring it back, unless they hid it themselves.
    if a=u and not exists (select 1 from public.audit_log where target_id=p_id and action=v_name||'_hidden' and actor_id=u and created_at>=h) then
      raise exception 'own_message' using errcode='42501';
    end if;
    -- The reports that hiding it settled wait again.
    if p_what='post' then update public.community_reports set reviewed_at=null where post_id=p_id and reviewed_at=h;
    elsif p_what='family' then update public.family_reports set reviewed_at=null where message_id=p_id and reviewed_at=h; end if;
    execute format('update public.%I set hidden_at=null where id=$1',v_table) using p_id;
  else
    if p_do='hide' then
      if h is not null then return; end if;
      execute format('update public.%I set hidden_at=now() where id=$1',v_table) using p_id;
    end if;
    if p_what='post' then update public.community_reports set reviewed_at=now() where post_id=p_id and reviewed_at is null;
    elsif p_what='family' then update public.family_reports set reviewed_at=now() where message_id=p_id and reviewed_at is null; end if;
  end if;
  insert into public.audit_log(space_id,actor_id,action,target_table,target_id)
  values (s,u,case p_do when 'hide' then v_name||'_hidden' when 'show' then v_name||'_shown' else split_part(v_name,'.',1)||'.report_reviewed' end,v_table,p_id);
end $$;

-- An app still open from before calls this one. The same rule, so a moderator can't hide a family's post unreported.
create or replace function public.moderate_community_post(p_post uuid,p_hide boolean)
returns void language sql security definer set search_path = '' as $$
  select public.moderate_message('post',p_post,case when p_hide then 'hide' else 'keep' end)
$$;

-- What was hidden in the last 30 days, newest first, so a mistake can be put right later.
create function public.hidden_messages(p_space uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare u uuid := private.current_user_id();
begin
  if not private.has_role(p_space,'{owner,admin,moderator}') then raise exception 'moderator_required' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('what',x.what,'id',x.id,'body',x.body,'author',coalesce(a.first_name,'Member'),'anonymous',x.anonymous,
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
      order by hidden_at desc,id limit 50
    ) x join public.profiles a on a.id=x.author_id),'[]'::jsonb);
end $$;

CREATE OR REPLACE FUNCTION private.visible_community_post(p community_posts)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(private.community_allowed(p.space_id) and (p.hidden_at is null or p.author_id=private.current_user_id())
    and (p.family_id is null or p.family_id=private.current_family(private.current_user_id(),p.space_id))
    and (p.repost_of is null or exists (select 1 from public.community_posts original
      where original.id=p.repost_of and original.hidden_at is null and original.space_id=p.space_id
        and (original.family_id is null or original.family_id=private.current_family(private.current_user_id(),p.space_id))
        and not exists (select 1 from public.community_preferences f where f.space_id=p.space_id
          and f.user_id=private.current_user_id() and f.author_id=original.author_id and f.muted and not original.anonymous)))
    and not exists (select 1 from public.community_preferences f where f.space_id=p.space_id
      and f.user_id=private.current_user_id() and f.author_id=p.author_id and f.muted and not p.anonymous),false)
$function$;

CREATE OR REPLACE FUNCTION private.community_post_card(p community_posts)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('id',p.id,'kind',p.kind,'body',p.body,'anonymous',p.anonymous,'family',p.family_id is not null,
    'author',case when not p.anonymous then coalesce((select first_name from public.profiles where id=p.author_id),'Member') end,
    'attachment', (select f.kind from public.community_posts original join public.files f on f.id=original.file_id
      where original.id=coalesce(p.repost_of,p.id)),
    -- Dec-54: how many photos the post has (1 to 4), for the card's gallery.
    'images', (select case when f.kind = 'post_image' then 1 + cardinality(original.extra_file_ids) else 0 end
      from public.community_posts original join public.files f on f.id=original.file_id where original.id=coalesce(p.repost_of,p.id)),
    'created_at',p.created_at,'repost',p.repost_of is not null,
    'me',p.author_id=private.current_user_id(),
    'followed',not p.anonymous and exists (select 1 from public.community_preferences f where f.space_id=p.space_id and f.user_id=private.current_user_id() and f.author_id=p.author_id and f.followed),
    'reaction_count',(select count(*) from public.community_reactions where post_id=p.id),
    'reacted',exists (select 1 from public.community_reactions where post_id=p.id and user_id=private.current_user_id()
       and (p.kind<>'dua' or reaction_day=private.member_date(p.space_id,private.current_user_id()))),
    'reply_count',(select count(*) from public.community_replies where post_id=p.id and hidden_at is null),
    -- HIDE: only the author still gets a hidden post, to be told so.
    'hidden',p.hidden_at is not null,
    'can_hide',private.may_hide(p.space_id,p.family_id,exists (select 1 from public.community_reports q where q.post_id=p.id)),
    -- RANT-LINKEDIN.
    'saved',exists (select 1 from public.post_saves s where s.post_id=p.id and s.user_id=private.current_user_id()),
    'belt',case when not p.anonymous then (select b.belt from public.member_belts b
      where b.space_id=p.space_id and b.user_id=p.author_id order by b.rank desc limit 1) end,
    'family_name',case when not p.anonymous then (select bf.name from public.buddy_families bf
      where bf.id=private.current_family(p.author_id,p.space_id)) end,
    -- The author of an anonymous post replies as "Anonymous", as community_post's replies already do.
    'newest_reply',(select jsonb_build_object('author',case when p.anonymous and p.author_id=r.author_id then 'Anonymous'
        else coalesce((select first_name from public.profiles where id=r.author_id),'Member') end,
        'body',r.body)
      from public.community_replies r where r.post_id=p.id and r.hidden_at is null order by r.created_at desc, r.id desc limit 1))
$function$;

create or replace function public.community_post(p_post uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare p public.community_posts := private.require_community_post(p_post); u uuid := private.current_user_id();
begin
  return jsonb_build_object('post',private.community_post_card(p),'replies',coalesce((
    -- A hidden comment that someone replied to keeps its place, with no name or words, so the reply still makes sense.
    select jsonb_agg(jsonb_build_object('id',r.id,'parent_id',r.parent_id,'hidden',r.hidden_at is not null,'me',r.author_id=u,'author',
      case when r.hidden_at is not null and r.author_id<>u then null
           when p.anonymous and p.author_id=r.author_id then 'Anonymous' else coalesce(a.first_name,'Member') end,
      'body',case when r.hidden_at is null or r.author_id=u then r.body end) order by r.created_at,r.id)
    from (select * from public.community_replies c where c.post_id=p.id
            and (c.hidden_at is null or c.author_id=u or exists (select 1 from public.community_replies k where k.parent_id=c.id and k.hidden_at is null))
           order by created_at desc,id limit 100) r
    join public.profiles a on a.id=r.author_id),'[]'::jsonb));
end $$;

CREATE OR REPLACE FUNCTION public.community_review_queue(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.has_role(p_space,'{owner,admin,moderator}') then raise exception 'moderator_required' using errcode='42501'; end if;
  return coalesce((with waiting as (
    -- What still waits, and for each report whether it is that person's latest, second latest and so on.
    select w.*,row_number() over (partition by w.reporter_id order by w.reported_at desc,w.id) as turn from (
      select 'post' as what,r.post_id as id,r.reporter_id,r.reason,r.reported_at
        from public.community_reports r join public.community_posts p on p.id=r.post_id
        where p.space_id=p_space and p.hidden_at is null and r.reviewed_at is null
      union all
      select 'family',r.message_id,r.reporter_id,r.reason,r.reported_at
        from public.family_reports r join public.family_posts m on m.id=r.message_id
        where m.space_id=p_space and m.hidden_at is null and r.reviewed_at is null
    ) w
  ) select jsonb_agg(to_jsonb(q) - 'turn' order by turn,newest desc) from (
    select 'post' as what,p.id,p.body,coalesce(a.first_name,'Member') as author,p.author_id,p.anonymous,
      (select f.kind from public.community_posts original join public.files f on f.id=original.file_id
        where original.id=coalesce(p.repost_of,p.id)) as attachment,
      (select case when f.kind = 'post_image' then 1 + cardinality(original.extra_file_ids) else 0 end
         from public.community_posts original join public.files f on f.id=original.file_id
        where original.id=coalesce(p.repost_of,p.id)) as images,
      array_agg(r.reason order by r.reported_at desc) as reasons,max(r.reported_at) as newest,
      null::text as family,null::uuid as voice,null::integer as seconds,min(r.turn) as turn
    from public.community_posts p join waiting r on r.what='post' and r.id=p.id
    join public.profiles a on a.id=p.author_id
    group by p.id,a.first_name
    union all
    select 'family',m.id,m.body,coalesce(a.first_name,'Member'),m.author_id,false,null,0,
      array_agg(r.reason order by r.reported_at desc),max(r.reported_at),f.name,m.voice_file_id,v.duration_seconds,min(r.turn)
    from public.family_posts m join waiting r on r.what='family' and r.id=m.id
    join public.profiles a on a.id=m.author_id join public.buddy_families f on f.id=m.family_id
    left join public.files v on v.id=m.voice_file_id
    group by m.id,a.first_name,f.name,v.duration_seconds
    order by turn,newest desc limit 50
  ) q),'[]'::jsonb);
end $function$;

-- The family chat: a hidden message reaches only whoever wrote it.
alter policy family_posts_select on public.family_posts using (
  (private.is_family_member(family_id) or private.has_role(space_id,'{owner,admin}'))
  and (hidden_at is null or author_id=(select private.current_user_id()))
);

-- And its voice note, except for whoever is looking at a report of it.
create function private.may_hear_family_note(p_file uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.family_posts m where m.voice_file_id=p_file and m.author_id is not null and m.hidden_at is null
    and (private.is_family_member(m.family_id)
      or (private.has_role(m.space_id,'{owner,admin,moderator}')
          and exists (select 1 from public.family_reports r where r.message_id=m.id and r.reviewed_at is null))))
$$;
alter policy files_select_family_voice on public.files using (kind='post_voice_note' and private.may_hear_family_note(id));

revoke execute on function private.may_hide(uuid,uuid,boolean),private.may_hear_family_note(uuid),public.report_family_message(uuid,text),
  public.moderate_message(text,uuid,text),public.hidden_messages(uuid) from public,anon,authenticated;
grant execute on function private.may_hear_family_note(uuid),public.report_family_message(uuid,text),
  public.moderate_message(text,uuid,text),public.hidden_messages(uuid) to authenticated;
