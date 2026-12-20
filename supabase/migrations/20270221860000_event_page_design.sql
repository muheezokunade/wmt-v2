-- EVENTS-DESIGN (Muheez, 20 Dec): the event page as designed on the canvas. Registering sits on the first screen,
-- with "N people are going" above the form, and a scene can show a row of short chips (the four pillars).
--
-- 1. private.event_scenes_ok: a scene may also carry "chips", up to six short labels. Nothing else changes.
-- 2. public.event_going(key): how many have registered for a published event, and the first letter of the latest
--    four first names (never a name, email or number). Anyone may call it, like event_page(key).
-- 3. Goal-Setting Night 2027's copy, as designed: the subline under the date, and the pillars on "Plan 2027 together".

create or replace function private.event_scenes_ok(p_scenes jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p_scenes) = 'array' and jsonb_array_length(p_scenes) <= 3
     and not exists (
       select 1 from jsonb_array_elements(p_scenes) x
        where jsonb_typeof(x) <> 'object'
           or (select count(*) from jsonb_object_keys(x) k where k not in ('title', 'text', 'image', 'chips')) > 0
           or jsonb_typeof(x -> 'title') is distinct from 'string' or char_length(x ->> 'title') not between 1 and 80
           or jsonb_typeof(x -> 'text') is distinct from 'string' or char_length(x ->> 'text') > 200
           or jsonb_typeof(x -> 'image') is distinct from 'string' or (x ->> 'image') !~ '^[a-z0-9-]{2,40}$'
           or (x ? 'chips' and (
                 jsonb_typeof(x -> 'chips') is distinct from 'array' or jsonb_array_length(x -> 'chips') > 6
                 or exists (select 1 from jsonb_array_elements(x -> 'chips') c
                             where jsonb_typeof(c) is distinct from 'string' or char_length(c #>> '{}') not between 1 and 20))))
$$;

create function public.event_going(p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_going integer;
  v_initials jsonb;
begin
  if not exists (select 1 from public.events e where e.key = p_key and e.published) then
    return null;
  end if;
  select count(*)::integer into v_going from public.event_registrations r where r.event_key = p_key;
  select coalesce(jsonb_agg(x.letter), '[]'::jsonb) into v_initials
    from (select upper(left(r.first_name, 1)) as letter
            from public.event_registrations r
           where r.event_key = p_key
           order by r.created_at desc
           limit 4) x;
  return jsonb_build_object('going', v_going, 'initials', v_initials);
end
$$;
revoke execute on function public.event_going(text) from public;
grant execute on function public.event_going(text) to anon, authenticated;

update public.events
   set subline = 'Online · Free · One hour',
       scenes = '[{"title": "Look back on 2026", "text": "An honest hour on what worked, what didn’t, and why.", "image": "gsn-reflect"},
                  {"title": "Plan 2027 together", "text": "Set one goal for each area of life, with people setting theirs beside you.", "image": "gsn-together",
                   "chips": ["Faith", "Health", "Learning", "Work"]},
                  {"title": "Start on 1 January", "text": "Leave with your first week of daily actions, ready to tick.", "image": "gsn-dawn"}]'::jsonb,
       updated_at = now()
 where key = 'goal-setting-night-2027';
