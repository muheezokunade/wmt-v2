-- EVENT-RECORDING (Reviewer, 31 Dec): after an event, its recording opens for whoever answers a short feedback form.
--
-- 1. public.events.recording_url: the YouTube link an owner or admin pastes in. event_page() says only whether there is one.
-- 2. public.event_feedback: one row per event and email; sending again updates it. RLS on, no access for anon or authenticated.
-- 3. public.submit_event_feedback(...): service_role only (the registration Worker, rate-limited by address). It checks every
--    field again and answers with the link and nothing else, the same whether the email is new, was used before or is a member's.
-- 4. public.admin_event_feedback(key): counts for the owner and admins; the answers, with names and emails, for the owner
--    (OWNER-ONLY), as admin_event_registrations does.
-- 5. Deleting an account deletes its feedback with its sign-ups (DELETE-SIGN-UPS).
-- Numbered before 20270222997570, so it can go live before Saturday's updates. Nothing is sent, and no row is changed here.
-- Undo: scripts/oneoff/2027-01-event-feedback-undo.sql.

alter table public.events add column recording_url text constraint events_recording_url_ok check (
  recording_url is null or (char_length(recording_url) <= 300 and recording_url ~
    '^https://((www\.|m\.)?youtube\.com/(watch\?([A-Za-z0-9_=%.-]+&)*v=[A-Za-z0-9_-]{11}(&[A-Za-z0-9_=%.&-]*)?|live/[A-Za-z0-9_-]{11}(\?[A-Za-z0-9_=%.&-]*)?)|youtu\.be/[A-Za-z0-9_-]{11}(\?[A-Za-z0-9_=%.&-]*)?)$'));

create table public.event_feedback (
  id          uuid primary key default gen_random_uuid(),
  event_key   text not null references public.events (key) on update cascade on delete cascade,
  first_name  text not null check (char_length(first_name) between 1 and 80 and first_name = btrim(first_name)),
  email       text not null check (char_length(email) <= 254 and email = lower(btrim(email))
                                   and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  was_there   boolean not null,
  rating      smallint check (rating between 1 and 4),
  takeaway    text check (char_length(takeaway) between 1 and 2000),
  better      text check (char_length(better) between 1 and 2000),
  wmt         text not null check (wmt in ('in', 'want', 'not_now')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (event_key, email),
  constraint event_feedback_rating_if_there check (was_there = (rating is not null))
);
alter table public.event_feedback enable row level security;
revoke all on public.event_feedback from public, anon, authenticated;

create or replace function public.event_page(p_key text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.event_public(e) || jsonb_build_object('has_recording', e.recording_url is not null)
    from public.events e where e.key = p_key and e.published
$$;

create function public.submit_event_feedback(
  p_event text, p_first_name text, p_email text, p_was_there boolean, p_rating integer,
  p_takeaway text, p_better text, p_wmt text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.events;
  v_first text := btrim(regexp_replace(coalesce(p_first_name, ''), '\s+', ' ', 'g'));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_takeaway text := nullif(btrim(p_takeaway, E' \t\r\n'), '');
  v_better text := nullif(btrim(p_better, E' \t\r\n'), '');
begin
  select * into v_event from public.events e where e.key = p_event;
  if not found or not v_event.published then
    raise exception 'event_not_found' using errcode = '22023';
  end if;
  if v_event.recording_url is null then
    raise exception 'no_recording' using errcode = '22023';
  end if;
  if char_length(v_first) not between 1 and 80
     or char_length(v_email) > 254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     or p_was_there is null
     or (p_was_there and (p_rating is null or p_rating not between 1 and 4))
     or (not p_was_there and p_rating is not null)
     or char_length(v_takeaway) > 2000 or char_length(v_better) > 2000
     or p_wmt is null or p_wmt not in ('in', 'want', 'not_now') then
    raise exception 'invalid_feedback' using errcode = '22023';
  end if;
  insert into public.event_feedback as f (event_key, first_name, email, was_there, rating, takeaway, better, wmt)
  values (p_event, v_first, v_email, p_was_there, p_rating, v_takeaway, v_better, p_wmt)
  on conflict (event_key, email) do update
     set first_name = excluded.first_name, was_there = excluded.was_there, rating = excluded.rating,
         takeaway = excluded.takeaway, better = excluded.better, wmt = excluded.wmt, updated_at = now();
  return jsonb_build_object('recording_url', v_event.recording_url);
end
$$;
revoke execute on function public.submit_event_feedback(text, text, text, boolean, integer, text, text, text) from public, anon, authenticated;
grant execute on function public.submit_event_feedback(text, text, text, boolean, integer, text, text, text) to service_role;

create function public.admin_event_feedback(p_event text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_space uuid := (select e.space_id from public.events e where e.key = p_event);
begin
  if v_space is null or not private.has_role(v_space, '{owner,admin}') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'event', p_event,
      'count', count(*),
      'not_there', count(*) filter (where not f.was_there),
      'ratings', jsonb_build_object('1', count(*) filter (where f.rating = 1), '2', count(*) filter (where f.rating = 2),
                                    '3', count(*) filter (where f.rating = 3), '4', count(*) filter (where f.rating = 4)),
      'wmt', jsonb_build_object('in', count(*) filter (where f.wmt = 'in'), 'want', count(*) filter (where f.wmt = 'want'),
                                'not_now', count(*) filter (where f.wmt = 'not_now')),
      'feedback', coalesce(jsonb_agg(jsonb_build_object(
          'first_name', f.first_name, 'email', f.email, 'was_there', f.was_there, 'rating', f.rating, 'takeaway', f.takeaway,
          'better', f.better, 'wmt', f.wmt, 'created_at', f.created_at, 'updated_at', f.updated_at)
        order by f.updated_at desc, f.email) filter (where private.is_owner(v_space)), '[]'::jsonb))
      from public.event_feedback f where f.event_key = p_event);
end
$$;
revoke execute on function public.admin_event_feedback(text) from public, anon;
grant execute on function public.admin_event_feedback(text) to authenticated;

-- The link in Admin > Events. An app from before this update doesn't send it, and saving there leaves it as it was.
do $$
declare
  r record;
  def text;
begin
  for r in select * from (values
    ('public.admin_events()', '''whatsapp_link'', e.whatsapp_link,', '''whatsapp_link'', e.whatsapp_link, ''recording_url'', e.recording_url,'),
    ('public.admin_save_event(text, jsonb)', 'hero_image, scenes, status, published, created_by)', 'hero_image, scenes, status, published, created_by, recording_url)'),
    ('public.admin_save_event(text, jsonb)', '            private.current_user_id())',
      E'            private.current_user_id(),\n            nullif(btrim(coalesce(p_fields ->> ''recording_url'', '''')), ''''))'),
    ('public.admin_save_event(text, jsonb)', 'scenes = excluded.scenes,',
      E'scenes = excluded.scenes,\n           recording_url = case when p_fields ? ''recording_url'' then excluded.recording_url else e.recording_url end,'),
    ('public.admin_save_event(text, jsonb)', '''whatsapp_link'', v_row.whatsapp_link);', '''whatsapp_link'', v_row.whatsapp_link, ''recording_url'', v_row.recording_url);'),
    ('private.delete_sign_ups(uuid)', '  delete from public.event_registrations where email = v_email;',
      E'  delete from public.event_registrations where email = v_email;\n  delete from public.event_feedback where email = v_email;')
  ) as x (fn, was, becomes) loop
    def := pg_get_functiondef(r.fn::regprocedure);
    if (length(def) - length(replace(def, r.was, ''))) / length(r.was) <> 1 then
      raise exception 'EVENT-RECORDING: % has changed; update this migration', r.fn;
    end if;
    execute replace(def, r.was, r.becomes);
  end loop;
end $$;
