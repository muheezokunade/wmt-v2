-- DELETE-MY-POST (Reviewer, #830 25 Dec; Muheez: "implement the delete button now"): a member deletes their own post
-- (every kind, with or without a name) and their own comment. The old app had "Delete my rant".
--
-- A post: gone for everyone at once, from the feed, Saved, shares of it (reposts), its newest reply and the notifications
-- that open it; its photos and voice note go into the file queue (retention now: delete_expired_files removes them from
-- storage). Its comments, likes, saves and reports go with it (the existing ON DELETE CASCADEs).
--   Reported and not yet decided: it leaves every place at once (deleted_at, read by visible_community_post), but the row
--   and its files stay for the admins' review queue until the last report is decided; then the deletion finishes by
--   itself (community_reports_finish_delete).
-- A comment: deleted; any replies to it move up to where it was, so nobody else's words go with it.
--
-- Who: only the author, while an active member of the group. Anyone else (another member, an admin, someone in another
-- group) gets the same answer as for a post that doesn't exist, so nobody learns who wrote an unnamed post.
-- Twice in a row: the second call finds nothing and gets that same answer; the app treats it as already deleted.
-- Coins, XP and counts that came from the post: nothing is taken back (none are given for posting today; reactions count
-- only while the post exists). Admins still use Hide for other people's posts.

-- 1. The mark for a post deleted while a report waits. A short try at a time, as 800000 does.
do $$
declare
  v_start timestamptz := clock_timestamp();
begin
  loop
    begin
      set local lock_timeout = '400ms';
      alter table public.community_posts add column if not exists deleted_at timestamptz;
      exit;
    exception when lock_not_available then
      if clock_timestamp() - v_start > interval '60 seconds' then
        raise exception 'DELETE-MY-POST: community_posts stayed in use too long; nothing was changed' using errcode = 'P0001';
      end if;
      perform pg_sleep(0.2);
    end;
  end loop;
end $$;
comment on column public.community_posts.deleted_at is 'DELETE-MY-POST: its author deleted it while a report waited; shown to nobody, kept for the review until decided.';

-- 2. Deleted posts are visible to nobody, the author included, and a repost of one is gone too.
do $$
declare
  def text := pg_get_functiondef('private.visible_community_post(public.community_posts)'::regprocedure);
  a text := 'select coalesce(private.community_allowed(p.space_id) and (p.hidden_at is null or p.author_id=private.current_user_id())';
  b text := 'where original.id=p.repost_of and original.hidden_at is null and original.space_id=p.space_id';
begin
  if (length(def) - length(replace(def, a, ''))) / length(a) <> 1 or (length(def) - length(replace(def, b, ''))) / length(b) <> 1 then
    raise exception 'DELETE-MY-POST: private.visible_community_post has changed; update this migration';
  end if;
  def := replace(def, a, 'select coalesce(private.community_allowed(p.space_id) and p.deleted_at is null and (p.hidden_at is null or p.author_id=private.current_user_id())');
  def := replace(def, b, 'where original.id=p.repost_of and original.hidden_at is null and original.deleted_at is null and original.space_id=p.space_id');
  execute def;
end $$;

-- 3. The deletion itself, shared by the author's call and the end of a review.
create function private.finish_post_deletion(p_post uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.community_posts;
begin
  select * into p from public.community_posts where id = p_post for update;
  if p.id is null then return; end if;
  -- Photos and the voice note, the post's and its reposts' (a repost has no files of its own today), into the file queue.
  update public.files set removed_at = coalesce(removed_at, now()), starred = false, retention_until = now()
   where id = p.file_id or id = any (coalesce(p.extra_file_ids, '{}'));
  -- The notifications that open it, for everyone.
  delete from public.notifications
   where space_id = p.space_id and url in ('/community/post/' || p.id, '/community/post/' || p.id || '/');
  delete from public.notifications n
   using public.community_posts r
   where r.repost_of = p.id and n.space_id = p.space_id and n.url = '/community/post/' || r.id;
  -- Comments, likes, saves, reports and reposts go with it (ON DELETE CASCADE).
  delete from public.community_posts where id = p.id;
end;
$$;
revoke all on function private.finish_post_deletion(uuid) from public, anon, authenticated;

create function public.delete_my_community_post(p_post uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  p public.community_posts;
begin
  select * into p from public.community_posts where id = p_post and deleted_at is null for update;
  -- One answer for a post that isn't there, one in another group, and someone else's (named or not).
  if p.id is null or v_user is null or p.author_id is distinct from v_user or not private.is_member(p.space_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p.space_id, v_user, 'community_post.deleted_by_author', 'community_posts', p.id,
          jsonb_build_object('kind', p.kind, 'reported', exists (select 1 from public.community_reports r where r.post_id = p.id and r.reviewed_at is null)));
  if exists (select 1 from public.community_reports r where r.post_id = p.id and r.reviewed_at is null) then
    -- Waiting for a decision: gone from every place now, kept for the review.
    update public.community_posts set deleted_at = now() where id = p.id;
    delete from public.notifications
     where space_id = p.space_id and url in ('/community/post/' || p.id, '/community/post/' || p.id || '/');
    delete from public.post_saves where post_id = p.id;
    return 'kept_for_review';
  end if;
  perform private.finish_post_deletion(p.id);
  return 'deleted';
end;
$$;
revoke all on function public.delete_my_community_post(uuid) from public, anon;
grant execute on function public.delete_my_community_post(uuid) to authenticated;

-- 4. The last report on a deleted post decided: the deletion finishes.
create function private.community_reports_finish_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.reviewed_at is not null and old.reviewed_at is null
     and exists (select 1 from public.community_posts p where p.id = new.post_id and p.deleted_at is not null)
     and not exists (select 1 from public.community_reports r where r.post_id = new.post_id and r.reviewed_at is null) then
    perform private.finish_post_deletion(new.post_id);
  end if;
  return null;
end;
$$;
revoke all on function private.community_reports_finish_delete() from public, anon, authenticated;
create trigger community_reports_finish_delete after update of reviewed_at on public.community_reports
  for each row execute function private.community_reports_finish_delete();

-- 5. Your own comment.
create function public.delete_my_community_reply(p_reply uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  r public.community_replies;
  v_space uuid;
begin
  select * into r from public.community_replies where id = p_reply for update;
  select space_id into v_space from public.community_posts where id = r.post_id;
  if r.id is null or v_user is null or r.author_id is distinct from v_user or v_space is null or not private.is_member(v_space) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- Replies to it move up to where it was: nobody else's words go with it.
  update public.community_replies set parent_id = r.parent_id where post_id = r.post_id and parent_id = r.id;
  delete from public.community_replies where id = r.id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space, v_user, 'community_reply.deleted_by_author', 'community_replies', r.id, jsonb_build_object('post_id', r.post_id));
  return 'deleted';
end;
$$;
revoke all on function public.delete_my_community_reply(uuid) from public, anon;
grant execute on function public.delete_my_community_reply(uuid) to authenticated;
