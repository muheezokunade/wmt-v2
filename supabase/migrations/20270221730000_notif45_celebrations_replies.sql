-- NOTIF-4/5 (#27, Muheez's decisions of 18 Dec): two notifications for the beta.
--
-- NOTIF-4, belts and medals. A new belt (every belt has a certificate, White excepted) sends one celebration:
-- "You've earned your Yellow belt 🎉", which opens Today, where the belt's sheet waits until she has seen it.
-- Any other certificate is a medal (G-18: one medal per certificate) and sends "New medal: 30-day streak", which
-- opens that medal. Medals are off (VITE_MEDALS), so medal notifications have their own flag, `medals`, off for
-- every Space until it's turned on with them. A belt is never also announced as a medal. Certificates carried over
-- from the old app, or dated more than a day back (the move, old streaks), are history, not news: nothing is sent.
--
-- NOTIF-5, direct replies. A reply from someone else on her rant or du'a sends "Aisha replied to your rant",
-- which opens the post. Likes, reactions and new posts send nothing. Replies to one post are grouped: a reply
-- joins the post's latest reply notification while it is still waiting to go out (quiet hours, say), or for an
-- hour after it was made; the title then says how many people replied ("Aisha and 2 others replied to your
-- rant"). Nothing for her own replies, a hidden post, a repost, someone she has muted, or after she has left.
--
-- Both are non-urgent: they wait out quiet hours, count toward the daily cap on non-urgent notifications, and
-- each has its own topic in the notification settings, so she can turn it off (NOTIF-1/2/3's shared parts).

select private.allow_feature_flag('medals', 'NOTIF-4: medal notifications stay off until medals are switched on (VITE_MEDALS)');

-- NOTIF-4 -------------------------------------------------------------------------------------------------------

create function private.certificate_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_topic text;
  v_title text;
  v_body text;
  v_url text;
begin
  if new.revoked_at is not null
     or new.issued_at < private.rules_now() - interval '1 day'
     or new.detail = 'Reached in WMT before the new app' then
    return null;
  end if;
  if new.kind = 'belt' then
    v_topic := 'belt';
    v_title := 'You''ve earned your ' || initcap(new.subject) || ' belt 🎉';
    v_body := coalesce(new.detail, 'Open Today to see it.');
    v_url := '/today';
  else
    if not public.feature_enabled('medals', new.space_id) then
      return null;
    end if;
    v_topic := 'medal';
    v_title := 'New medal: ' || case when new.kind = 'streak' then new.subject || '-day streak' else new.title end;
    v_body := coalesce(new.detail, 'Open your medals to see it.');
    v_url := '/you/medals/' || new.id;
  end if;
  perform private.queue_notification(new.space_id, new.user_id, 'system', left(v_title, 80), left(v_body, 200), v_url,
                                     v_topic || ':' || new.kind || ':' || new.subject, false, v_topic);
  return null;
end;
$$;
revoke execute on function private.certificate_notification() from public, anon, authenticated;
create trigger certificates_notify after insert on public.certificates
  for each row execute function private.certificate_notification();

-- NOTIF-5 -------------------------------------------------------------------------------------------------------

-- Who a grouped reply notification counts, so the title says how many people replied, not how many replies.
create table private.reply_notification_people (
  notification_id uuid not null references public.notifications (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  primary key (notification_id, user_id)
);
revoke all on private.reply_notification_people from public, anon, authenticated;

create function private.reply_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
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
$$;
revoke execute on function private.reply_notification() from public, anon, authenticated;
create trigger community_replies_notify after insert on public.community_replies
  for each row execute function private.reply_notification();
