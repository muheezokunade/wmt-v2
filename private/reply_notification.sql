-- private.reply_notification()
-- Can run it: only other database functions
-- Trigger: community_replies_notify on community_replies
-- Migrations that create or patch it:
--   20270221730000_notif45_celebrations_replies.sql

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
  if exists (select 1 from public.community_preferences c
              where c.space_id = p.space_id and c.user_id = p.author_id and c.author_id = new.author_id and c.muted) then
    return null;
  end if;
  v_what := case p.kind when 'rant' then 'rant' else 'du''a' end;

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
    insert into private.reply_notification_people (notification_id, user_id) values (v_open.id, new.author_id)
      on conflict do nothing;
    -- Still to go out (or never pushed): the title counts everyone so far. Once it has gone, it stays as it was.
    if v_open.push_status in ('queued', 'off') then
      select count(*) into v_people from private.reply_notification_people where notification_id = v_open.id;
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
    insert into private.reply_notification_people (notification_id, user_id) values (v_id, new.author_id)
      on conflict do nothing;
  end if;
  return null;
end;
$function$;
