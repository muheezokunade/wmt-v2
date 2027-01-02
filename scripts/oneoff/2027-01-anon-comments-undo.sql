-- ANON-COMMENTS undo (20270222997638), by itself. Staging first; production only with Muheez. Release the app without the
-- switch first. What is already up without a name stays that way: the column and everything that reads it stay, on purpose.
-- This only stops new ones: a comment asked for without a name is refused, never put up with one. An app that is still open
-- says "Couldn't send that", and by name it works. Under one's own anonymous post a comment never shows a name, so it's taken.
-- A second run changes nothing. To put it back, run the create function in 20270222997638 as "create or replace".
begin;
create or replace function public.reply_community_post(p_post uuid, p_id uuid, p_parent uuid, p_body text, p_anonymous boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare p public.community_posts := private.require_community_post(p_post);
begin
  if coalesce(p_anonymous, false) and not (p.anonymous and p.author_id = private.current_user_id()) then
    raise exception 'name_needed' using errcode = '22023';
  end if;
  insert into public.community_replies (id, post_id, author_id, parent_id, body, anonymous)
  values (p_id, p.id, private.current_user_id(), p_parent, btrim(p_body), p.anonymous and p.author_id = private.current_user_id()) on conflict (id) do nothing;
end $$;
commit;
