-- G-01: feed rows are served through scoped projections so anonymous authors never leak.
alter table public.files drop constraint files_kind_check, drop constraint files_voice_has_duration;
alter table public.files add constraint files_kind_check
  check (kind in ('reflection_note','buddy_note','post_voice_note','community_voice_note','post_image','donation_proof','journal_note')),
  add constraint files_voice_has_duration check ((kind in ('donation_proof','post_image')) = (duration_seconds is null)),
  add constraint files_post_image_type check (kind <> 'post_image' or mime in ('image/jpeg','image/png','image/webp')),
  add constraint files_community_voice_type
    check (kind <> 'community_voice_note' or mime in ('audio/webm','audio/ogg','audio/mp4'));
create table public.community_posts (
  id uuid primary key,
  space_id uuid not null references public.spaces(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('rant','dua','wins','deeds','announcement')),
  body text not null check (char_length(btrim(body)) between 2 and 2000),
  family_id uuid references public.buddy_families(id) on delete cascade,
  anonymous boolean not null,
  created_at timestamptz not null default now(),
  hidden_at timestamptz,
  file_id uuid unique references public.files(id) on delete set null,
  repost_of uuid references public.community_posts(id) on delete cascade,
  unique (author_id,repost_of),
  check (not anonymous or kind in ('rant','dua')),
  check (file_id is null or (kind = 'rant' and repost_of is null))
);
create index community_posts_feed on public.community_posts(space_id,kind,created_at desc,id) where hidden_at is null;

create table public.community_replies (
  id uuid primary key,
  post_id uuid not null references public.community_posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  parent_id uuid,
  body text not null check (char_length(btrim(body)) between 2 and 1000),
  created_at timestamptz not null default now(),
  unique (post_id,id),
  foreign key (post_id,parent_id) references public.community_replies(post_id,id) on delete cascade,
  check (id is distinct from parent_id)
);
create index community_replies_post on public.community_replies(post_id,created_at,id);

create table public.community_reactions (
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  reaction_day date not null,
  task_id uuid references public.tasks(id) on delete set null,
  primary key (post_id,user_id,reaction_day)
);

create table public.community_reports (
  post_id uuid not null references public.community_posts(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 2 and 500),
  reported_at timestamptz not null default now(),
  reviewed_at timestamptz,
  primary key (post_id,reporter_id)
);

create table public.community_preferences (
  space_id uuid not null,
  user_id uuid not null,
  author_id uuid not null references public.profiles(id) on delete cascade,
  muted boolean not null default false,
  followed boolean not null default false,
  primary key (space_id,user_id,author_id),
  foreign key (space_id,user_id) references public.memberships(space_id,user_id) on delete cascade
);

do $$
declare t text;
begin
  foreach t in array array['community_posts','community_replies','community_reactions','community_reports','community_preferences'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
  end loop;
end $$;

create function private.community_allowed(p_space uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_member(p_space) and exists (select 1 from public.space_settings where space_id=p_space and module_community)
$$;

create function private.visible_community_post(p public.community_posts)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.community_allowed(p.space_id) and p.hidden_at is null
    and (p.family_id is null or p.family_id=private.current_family(private.current_user_id(),p.space_id))
    and (p.repost_of is null or exists (select 1 from public.community_posts original
      where original.id=p.repost_of and original.hidden_at is null and original.space_id=p.space_id
        and (original.family_id is null or original.family_id=private.current_family(private.current_user_id(),p.space_id))
        and not exists (select 1 from public.community_preferences f where f.space_id=p.space_id
          and f.user_id=private.current_user_id() and f.author_id=original.author_id and f.muted and not original.anonymous)))
    and not exists (select 1 from public.community_preferences f where f.space_id=p.space_id
      and f.user_id=private.current_user_id() and f.author_id=p.author_id and f.muted and not p.anonymous),false)
$$;

create function private.require_community_post(p_post uuid)
returns public.community_posts language plpgsql stable security definer set search_path = '' as $$
declare p public.community_posts;
begin
  select * into p from public.community_posts where id=p_post and private.visible_community_post(community_posts);
  if not found then raise exception 'post_unavailable' using errcode='42501'; end if;
  return p;
end $$;

create function public.create_community_post(p_space uuid,p_id uuid,p_kind text,p_body text,p_anonymous boolean,p_family boolean,p_file uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := private.current_user_id(); f uuid;
begin
  if not private.community_allowed(p_space) or (p_kind='announcement' and not private.has_role(p_space,'{owner,admin,moderator}')) then
    raise exception 'community_unavailable' using errcode='42501';
  end if;
  if p_family then
    f := private.current_family(u,p_space);
    if f is null then raise exception 'family_unavailable' using errcode='22023'; end if;
  end if;
  if p_file is not null and not exists (
    select 1 from public.files where id=p_file and space_id=p_space and owner_id=u
      and kind in ('community_voice_note','post_image')
  ) then raise exception 'attachment_unavailable' using errcode='42501'; end if;
  insert into public.community_posts(id,space_id,author_id,kind,body,family_id,anonymous,file_id)
  values (p_id,p_space,u,p_kind,btrim(p_body),f,p_anonymous,p_file) on conflict(id) do nothing;
end $$;

create function private.community_post_card(p public.community_posts)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id',p.id,'kind',p.kind,'body',p.body,'anonymous',p.anonymous,'family',p.family_id is not null,
    'author',case when not p.anonymous then coalesce((select first_name from public.profiles where id=p.author_id),'Member') end,
    'attachment', (select f.kind from public.community_posts original join public.files f on f.id=original.file_id
      where original.id=coalesce(p.repost_of,p.id)),
    'created_at',p.created_at,'repost',p.repost_of is not null,
    'me',p.author_id=private.current_user_id(),
    'followed',not p.anonymous and exists (select 1 from public.community_preferences f where f.space_id=p.space_id and f.user_id=private.current_user_id() and f.author_id=p.author_id and f.followed),
    'reaction_count',(select count(*) from public.community_reactions where post_id=p.id),
    'reacted',exists (select 1 from public.community_reactions where post_id=p.id and user_id=private.current_user_id()
       and (p.kind<>'dua' or reaction_day=private.member_date(p.space_id,private.current_user_id()))),
    'reply_count',(select count(*) from public.community_replies where post_id=p.id))
$$;

create function public.community_feed(p_space uuid,p_kind text,p_page integer,p_session uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  prompts text[] := array['What small kindness could you do today?','What helped you show up today?','What’s one win you want to remember?'];
  v_result jsonb;
begin
  if not private.community_allowed(p_space) then raise exception 'community_unavailable' using errcode='42501'; end if;
  if p_page is null or p_page not between 1 and 1000 then raise exception 'invalid_page' using errcode='22023'; end if;
  with posts as (
    select p,created_at,id from public.community_posts p where space_id=p_space and kind=p_kind
      and private.visible_community_post(p) order by created_at desc,id offset (p_page-1)*20 limit 21
  ), first_page as (select * from posts order by created_at desc,id limit 20)
  select jsonb_build_object('posts',coalesce((select jsonb_agg(private.community_post_card(p) order by created_at desc,id) from first_page),'[]'::jsonb),
    'more',(select count(*)>20 from posts),
    'can_moderate',private.has_role(p_space,'{owner,admin,moderator}'),
    'prompt',prompts[1+mod(abs(hashtext(coalesce(p_session::text,''))::bigint),cardinality(prompts))::int])
  into v_result;
  return v_result;
end $$;

create function public.community_post(p_post uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare p public.community_posts := private.require_community_post(p_post);
begin
  return jsonb_build_object('post',private.community_post_card(p),'replies',coalesce((
    select jsonb_agg(jsonb_build_object('id',r.id,'parent_id',r.parent_id,'author',
      case when p.anonymous and p.author_id=r.author_id then 'Anonymous' else coalesce(u.first_name,'Member') end,
      'body',r.body) order by r.created_at,r.id)
    from (select * from public.community_replies where post_id=p.id order by created_at desc,id limit 100) r
    join public.profiles u on u.id=r.author_id),'[]'::jsonb));
end $$;

create function public.repost_community_post(p_post uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare p public.community_posts := private.require_community_post(p_post);
begin
  if p.kind<>'rant' or p.repost_of is not null then raise exception 'repost_unavailable' using errcode='22023'; end if;
  insert into public.community_posts (id,space_id,author_id,kind,body,family_id,anonymous,repost_of)
  values (gen_random_uuid(),p.space_id,private.current_user_id(),p.kind,p.body,p.family_id,false,p.id)
  on conflict (author_id,repost_of) do nothing;
end $$;

create function public.reply_community_post(p_post uuid,p_id uuid,p_parent uuid,p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare p public.community_posts := private.require_community_post(p_post);
begin
  insert into public.community_replies(id,post_id,author_id,parent_id,body)
  values(p_id,p.id,private.current_user_id(),p_parent,btrim(p_body)) on conflict(id) do nothing;
end $$;

-- One-off deeds keep the normal Today lock and do not create a goal.
alter table public.tasks drop constraint tasks_goal_or_builtin;
alter table public.tasks add column one_off boolean not null default false,
  add constraint tasks_goal_or_builtin check ((goal_id is null) = (builtin is not null or one_off)
    and (not one_off or (builtin is null and effective_to is not null and effective_to=effective_from)));

create or replace function private.tasks_on(p_space uuid,p_user uuid,p_day date)
returns setof public.tasks language sql stable security definer set search_path = '' as $$
  select t.* from public.tasks t left join public.goals g on g.id=t.goal_id
  where t.space_id=p_space and t.owner_id=p_user
    and (case when t.one_off then t.effective_from=p_day
      when t.builtin is not null then coalesce((select s.salah_built_in from public.space_settings s where s.space_id=p_space),false)
      else g.month=date_trunc('month',p_day)::date and (g.dropped_from is null or p_day<g.dropped_from) end)
    and p_day>=t.effective_from and (t.effective_to is null or p_day<=t.effective_to)
    and case t.schedule when 'daily' then true when 'weekdays' then extract(isodow from p_day) between 1 and 5
      else extract(dow from p_day)::smallint=any(t.days) end
$$;

create function public.react_community_post(p_post uuid,p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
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
end $$;

create function public.set_community_preference(p_post uuid,p_preference text,p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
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
end $$;

create function public.report_community_post(p_post uuid,p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare p public.community_posts := private.require_community_post(p_post);
begin
  insert into public.community_reports(post_id,reporter_id,reason)
  values (p.id,private.current_user_id(),btrim(p_reason)) on conflict do nothing;
end $$;

create function public.community_review_queue(p_space uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_role(p_space,'{owner,admin,moderator}') then raise exception 'moderator_required' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(q) order by newest desc) from (
    select p.id,p.body,coalesce(a.first_name,'Member') as author,p.author_id,p.anonymous,
      (select f.kind from public.community_posts original join public.files f on f.id=original.file_id
        where original.id=coalesce(p.repost_of,p.id)) as attachment,
      array_agg(r.reason order by r.reported_at desc) as reasons,max(r.reported_at) as newest
    from public.community_posts p join public.community_reports r on r.post_id=p.id
    join public.profiles a on a.id=p.author_id
    where p.space_id=p_space and p.hidden_at is null and r.reviewed_at is null
    group by p.id,a.first_name order by max(r.reported_at) desc limit 50
  ) q),'[]'::jsonb);
end $$;

create function public.moderate_community_post(p_post uuid,p_hide boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare s uuid;
begin
  select space_id into s from public.community_posts where id=p_post for update;
  if s is null or not private.has_role(s,'{owner,admin,moderator}') then raise exception 'moderator_required' using errcode='42501'; end if;
  if p_hide then update public.community_posts set hidden_at=coalesce(hidden_at,now()) where id=p_post; end if;
  update public.community_reports set reviewed_at=now() where post_id=p_post and reviewed_at is null;
  insert into public.audit_log(space_id,actor_id,action,target_table,target_id)
  values(s,private.current_user_id(),case when p_hide then 'community.post_hidden' else 'community.report_reviewed' end,'community_posts',p_post);
end $$;

-- The files Worker calls this with the viewer's JWT. Do not grant read access to the files
-- row: it contains owner_id, which would identify the author of an anonymous post.
create function public.community_media(p_post uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('r2_key',f.r2_key,'mime',f.mime)
    from public.community_posts p
    join public.community_posts original on original.id=coalesce(p.repost_of,p.id)
    join public.files f on f.id=original.file_id and f.space_id=p.space_id
   where p.id=p_post and original.hidden_at is null and p.hidden_at is null
     and (
       private.visible_community_post(p)
       or (private.has_role(p.space_id,'{owner,admin,moderator}')
           and exists (select 1 from public.community_reports r where r.post_id=p.id and r.reviewed_at is null))
     )
$$;

revoke execute on function public.community_media(uuid) from public,anon;
grant execute on function public.community_media(uuid) to authenticated;

revoke execute on function private.community_allowed(uuid),private.visible_community_post(public.community_posts),
  private.require_community_post(uuid),private.community_post_card(public.community_posts) from public,anon,authenticated;
revoke execute on function public.create_community_post(uuid,uuid,text,text,boolean,boolean,uuid),public.community_feed(uuid,text,integer,uuid),
  public.community_post(uuid),public.repost_community_post(uuid),public.reply_community_post(uuid,uuid,uuid,text),public.react_community_post(uuid,boolean),
  public.set_community_preference(uuid,text,boolean),public.report_community_post(uuid,text),public.community_review_queue(uuid),
  public.moderate_community_post(uuid,boolean) from public,anon;
grant execute on function public.create_community_post(uuid,uuid,text,text,boolean,boolean,uuid),public.community_feed(uuid,text,integer,uuid),
  public.community_post(uuid),public.repost_community_post(uuid),public.reply_community_post(uuid,uuid,uuid,text),public.react_community_post(uuid,boolean),
  public.set_community_preference(uuid,text,boolean),public.report_community_post(uuid,text),public.community_review_queue(uuid),
  public.moderate_community_post(uuid,boolean) to authenticated;
