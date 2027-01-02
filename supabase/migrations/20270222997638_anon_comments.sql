-- ANON-COMMENTS (Muheez, 2 January 2027): a comment can go up without a name, on any post. The app starts it that way on a
-- rant and a du'a, as posts do.
--   * Nobody is told who wrote it: not the post's author, a moderator, an admin or the owner. They can still hide it.
--   * Comments from before keep their name. An app from before sends no p_anonymous, and comments by name as it always has.
--   * Its notification says "Someone", stands apart from the named ones, and comes even from somebody the reader muted.
--   * "Hide everything from the last day" and its number are about comments by name. One without a name is hidden on its own.
--   * Nothing ties one to its writer except the row itself, which no one reads directly.
-- Undo: scripts/oneoff/2027-01-anon-comments-undo.sql, by itself. It never puts a name back on a comment.

alter table public.community_replies add column anonymous boolean not null default false;

-- A comment without a name has a notification of its own, never joined to the named ones and with no number of people:
-- "Aisha replied", then one more comment and no change, would say it was Aisha's.
create function private.tell_nameless(p public.community_posts)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := private.rules_now();
begin
  if exists (select 1 from public.notifications n
              where n.space_id = p.space_id and n.user_id = p.author_id and n.dedupe_key like 'reply-nameless:' || p.id || ':%'
                and (n.push_status = 'queued'
                     or to_timestamp(split_part(n.dedupe_key, ':', 3), 'YYYYMMDDHH24MISS')::timestamp at time zone 'UTC'
                        > v_now - interval '1 hour')) then
    return;
  end if;
  perform private.queue_notification(p.space_id, p.author_id, 'system',
                                     'Someone replied to your ' || case p.kind when 'rant' then 'rant' else 'du''a' end,
                                     'Tap to read the reply.', '/community/post/' || p.id,
                                     'reply-nameless:' || p.id || ':' || to_char(v_now at time zone 'UTC', 'YYYYMMDDHH24MISS'),
                                     false, 'reply');
end $$;
revoke all on function private.tell_nameless(public.community_posts) from public, anon, authenticated;

-- Who a named notification counts, now one row a comment, so that one comment can leave it. `counted`: it came while the
-- title could still change; once the notification has gone out, later ones join without changing it.
alter table private.reply_notification_people
  drop constraint reply_notification_people_pkey,
  add column reply_id uuid,
  add column counted boolean not null default true,
  add column at timestamptz,
  add column seq bigint generated always as identity primary key;
create index reply_notification_people_notification on private.reply_notification_people (notification_id);
create unique index reply_notification_people_reply on private.reply_notification_people (reply_id);

-- A comment that went by name is now without one: the post's author's notifications become what they'd be if it had been from
-- the start. It leaves the named one it was in, which is then about who is left, and it gets the nameless one.
-- Known and left: the hour that notification was open for still began with the comment taken back, so a later one by name can
-- get its own instead of joining. That can show that something was taken back, never whose it was.
create function private.untell_named(p public.community_posts, p_reply uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_note uuid;
  v_counted boolean;
  v_people integer;
  v_name text;
  v_from timestamptz;
begin
  delete from private.reply_notification_people w where w.reply_id = p_reply returning w.notification_id, w.counted into v_note, v_counted;
  if v_note is not null and not exists (select 1 from private.reply_notification_people w where w.notification_id = v_note) then
    delete from public.notifications n where n.id = v_note;
  elsif v_note is not null then
    if v_counted then
      -- It was the only one that did: whoever came next is who it's about.
      if not exists (select 1 from private.reply_notification_people w where w.notification_id = v_note and w.counted) then
        update private.reply_notification_people w set counted = true
         where w.seq = (select min(x.seq) from private.reply_notification_people x where x.notification_id = v_note);
      end if;
      select count(distinct w.user_id) into v_people from private.reply_notification_people w where w.notification_id = v_note and w.counted;
      select split_part(coalesce(nullif(btrim(a.first_name), ''), 'Someone'), ' ', 1) into v_name
        from private.reply_notification_people w join public.profiles a on a.id = w.user_id
       where w.notification_id = v_note and w.counted order by w.seq limit 1;
      update public.notifications n
         set title = left(v_name || case v_people when 1 then '' when 2 then ' and 1 other' else ' and ' || (v_people - 1) || ' others' end
                          || ' replied to your ' || case p.kind when 'rant' then 'rant' else 'du''a' end, 80),
             body = case v_people when 1 then 'Tap to read the reply.' else 'Tap to read the replies.' end
       where n.id = v_note;
    end if;
    -- It starts when the first one left in it came, unless another already starts in that very second.
    select min(w.at) into v_from from private.reply_notification_people w where w.notification_id = v_note;
    update public.notifications n
       set created_at = v_from, dedupe_key = 'reply:' || p.id || ':' || to_char(v_from at time zone 'UTC', 'YYYYMMDDHH24MISS')
     where n.id = v_note and v_from is not null
       and split_part(n.dedupe_key, ':', 3) < to_char(v_from at time zone 'UTC', 'YYYYMMDDHH24MISS')
       and not exists (select 1 from public.notifications o
                        where o.space_id = n.space_id and o.user_id = n.user_id
                          and o.dedupe_key = 'reply:' || p.id || ':' || to_char(v_from at time zone 'UTC', 'YYYYMMDDHH24MISS'));
  end if;
  -- The trigger's own rules for who is told. The name has come off above whatever they say.
  if p.kind in ('rant', 'dua') and p.repost_of is null and p.hidden_at is null and p.author_id <> p_user
     and exists (select 1 from public.memberships m where m.space_id = p.space_id and m.user_id = p.author_id and m.status = 'active') then
    perform private.tell_nameless(p);
  end if;
end $$;
revoke all on function private.untell_named(public.community_posts, uuid, uuid) from public, anon, authenticated;

drop function public.reply_community_post(uuid, uuid, uuid, text);
create function public.reply_community_post(p_post uuid, p_id uuid, p_parent uuid, p_body text, p_anonymous boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.community_posts := private.require_community_post(p_post);
  v_user uuid := private.current_user_id();
begin
  -- One at a time for one comment: sent again without a name while the first, by name, is still being saved, it waits and then
  -- finds it. Without this the name would stay. (It needs two connections, so the database tests can't show it.)
  perform pg_advisory_xact_lock(hashtextextended('reply:' || p_id, 0));
  -- The same comment sent again adds nothing. If it's without a name this time (the first went by name and its answer was
  -- lost), the name comes off, and its writer leaves the notification it made. It never goes back on.
  if coalesce(p_anonymous, false) then
    update public.community_replies r set anonymous = true
      where r.id = p_id and r.post_id = p.id and r.author_id = v_user and not r.anonymous;
    if found then
      perform private.untell_named(p, p_id, v_user);
      return;
    end if;
  end if;
  insert into public.community_replies (id, post_id, author_id, parent_id, body, anonymous)
  -- Under one's own anonymous post it never has a name, whatever the app sends.
  values (p_id, p.id, v_user, p_parent, btrim(p_body), coalesce(p_anonymous, false) or (p.anonymous and p.author_id = v_user)) on conflict (id) do nothing;
end $$;
revoke execute on function public.reply_community_post(uuid, uuid, uuid, text, boolean) from public, anon;
grant execute on function public.reply_community_post(uuid, uuid, uuid, text, boolean) to authenticated;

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
    -- ANON-COMMENTS: so does anyone who commented without their name.
    'newest_reply',(select jsonb_build_object('author',case when r.anonymous or (p.anonymous and p.author_id=r.author_id) then 'Anonymous'
        else coalesce((select first_name from public.profiles where id=r.author_id),'Member') end,
        'body',r.body)
      from public.community_replies r where r.post_id=p.id and r.hidden_at is null order by r.created_at desc, r.id desc limit 1))
$function$;

CREATE OR REPLACE FUNCTION public.community_post(p_post uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare p public.community_posts := private.require_community_post(p_post); u uuid := private.current_user_id();
begin
  return jsonb_build_object('post',private.community_post_card(p),'replies',coalesce((
    -- A hidden comment that someone replied to keeps its place, with no name or words, so the reply still makes sense.
    select jsonb_agg(jsonb_build_object('id',r.id,'parent_id',r.parent_id,'hidden',r.hidden_at is not null,'me',r.author_id=u,'author',
      case when r.hidden_at is not null and r.author_id<>u then null
           when r.anonymous or (p.anonymous and p.author_id=r.author_id) then 'Anonymous' else coalesce(a.first_name,'Member') end,
      'body',case when r.hidden_at is null or r.author_id=u then r.body end) order by r.created_at,r.id)
    from (select * from public.community_replies c where c.post_id=p.id
            and (c.hidden_at is null or c.author_id=u or exists (select 1 from public.community_replies k where k.parent_id=c.id and k.hidden_at is null))
           order by created_at desc,id limit 100) r
    join public.profiles a on a.id=r.author_id),'[]'::jsonb));
end $function$;

CREATE OR REPLACE FUNCTION public.hidden_messages(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        select 'comment','community.comment',r.id,r.body,r.author_id,r.anonymous or (p.anonymous and p.author_id=r.author_id),p.family_id,r.hidden_at,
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
end $function$;

CREATE OR REPLACE FUNCTION private.flood(p_space uuid, p_user uuid)
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when n>=10 then n else 0 end from (select
    (select count(*) from public.community_posts where space_id=p_space and author_id=p_user and hidden_at is null and created_at>now()-interval '24 hours')
    +(select count(*) from public.community_replies r join public.community_posts p on p.id=r.post_id
      where p.space_id=p_space and r.author_id=p_user and not r.anonymous and r.hidden_at is null and r.created_at>now()-interval '24 hours') as n) x
$function$;

CREATE OR REPLACE FUNCTION public.hide_recent_posts(p_space uuid, p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid := private.current_user_id(); v_set uuid := gen_random_uuid();
begin
  if not private.has_role(p_space,'{owner,admin}') then raise exception 'not_allowed' using errcode='42501'; end if;
  if p_user=u then raise exception 'yourself' using errcode='42501'; end if;
  if private.flood(p_space,p_user)=0 then raise exception 'too_few' using errcode='22023'; end if;
  with gone as (
    update public.community_posts set hidden_at=now()
      where space_id=p_space and author_id=p_user and hidden_at is null and created_at>now()-interval '24 hours' returning id
  ), settled as (
    update public.community_reports r set reviewed_at=now() from gone where r.post_id=gone.id and r.reviewed_at is null
  ) insert into public.audit_log(space_id,actor_id,action,target_table,target_id,details)
    select p_space,u,'community.post_hidden','community_posts',id,jsonb_build_object('set',v_set) from gone;
  with gone as (
    update public.community_replies r set hidden_at=now() from public.community_posts p
      where p.id=r.post_id and p.space_id=p_space and r.author_id=p_user and not r.anonymous and r.hidden_at is null and r.created_at>now()-interval '24 hours' returning r.id
  ) insert into public.audit_log(space_id,actor_id,action,target_table,target_id,details)
    select p_space,u,'community.comment_hidden','community_replies',id,jsonb_build_object('set',v_set) from gone;
end $function$;

CREATE OR REPLACE FUNCTION private.reply_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_now timestamptz := private.rules_now();
  p public.community_posts;
  v_what text;
  v_name text;
  v_open record;
  v_people integer;
  v_key text;
  v_id uuid;
begin
  select * into p from public.community_posts where id = new.post_id;
  if p.id is null or p.kind not in ('rant', 'dua') or p.repost_of is not null or p.hidden_at is not null
     or p.author_id = new.author_id then
    return null;
  end if;
  if not exists (select 1 from public.memberships m
                  where m.space_id = p.space_id and m.user_id = p.author_id and m.status = 'active') then
    return null;
  end if;
  -- ANON-COMMENTS: one without a name still comes from somebody muted: silence would say who it was.
  if not new.anonymous and exists (select 1 from public.community_preferences c
              where c.space_id = p.space_id and c.user_id = p.author_id and c.author_id = new.author_id and c.muted) then
    return null;
  end if;
  v_what := case p.kind when 'rant' then 'rant' else 'du''a' end;

  -- ANON-COMMENTS: one without a name is told apart from the named ones.
  if new.anonymous then
    perform private.tell_nameless(p);
    return null;
  end if;

  -- The post's latest reply notification, if a new reply still joins it. Its key carries when it was made.
  select n.id, n.title, n.push_status, n.dedupe_key into v_open
    from public.notifications n
   where n.space_id = p.space_id and n.user_id = p.author_id and n.dedupe_key like 'reply:' || p.id || ':%'
   order by n.dedupe_key desc
   limit 1;
  if v_open.id is not null
     and (v_open.push_status = 'queued'
          or to_timestamp(split_part(v_open.dedupe_key, ':', 3), 'YYYYMMDDHH24MISS')::timestamp at time zone 'UTC'
             > v_now - interval '1 hour') then
    insert into private.reply_notification_people (notification_id, user_id, reply_id, counted, at)
      values (v_open.id, new.author_id, new.id, v_open.push_status in ('queued', 'off'), v_now);
    -- Still to go out (or never pushed): the title counts everyone so far. Once it has gone, it stays as it was.
    if v_open.push_status in ('queued', 'off') then
      select count(distinct user_id) into v_people from private.reply_notification_people where notification_id = v_open.id and counted;
      update public.notifications n
         set title = left(split_part(v_open.title, ' ', 1)
                          || case when v_people = 1 then ''
                                  when v_people = 2 then ' and 1 other'
                                  else ' and ' || (v_people - 1) || ' others' end
                          || ' replied to your ' || v_what, 80),
             body = case when v_people = 1 then 'Tap to read the reply.' else 'Tap to read the replies.' end
       where n.id = v_open.id;
    end if;
    return null;
  end if;

  select coalesce(nullif(btrim(pr.first_name), ''), 'Someone') into v_name from public.profiles pr where pr.id = new.author_id;
  v_name := split_part(coalesce(v_name, 'Someone'), ' ', 1);
  v_key := 'reply:' || p.id || ':' || to_char(v_now at time zone 'UTC', 'YYYYMMDDHH24MISS');
  perform private.queue_notification(p.space_id, p.author_id, 'system', left(v_name || ' replied to your ' || v_what, 80),
                                     'Tap to read the reply.', '/community/post/' || p.id, v_key, false, 'reply');
  select n.id into v_id from public.notifications n
   where n.space_id = p.space_id and n.user_id = p.author_id and n.dedupe_key = v_key;
  if v_id is not null then
    insert into private.reply_notification_people (notification_id, user_id, reply_id, at) values (v_id, new.author_id, new.id, v_now);
  end if;
  return null;
end;
$function$;

notify pgrst, 'reload schema';
