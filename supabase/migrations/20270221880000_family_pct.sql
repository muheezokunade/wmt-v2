-- FAMILY-PCT (Muheez, #27, 20 Dec): "family members should always see each other's completion rate, so
-- they can nudge and support them. They can't see the task list, but they see the %."
--
-- Until now the family's % came behind the same consent as the task list (DEC-15, family_can_see), so
-- members who hadn't consented yet (moved members who haven't finished welcome) showed "private".
-- Now every current family member's day % and quiet days are shown to their family. Goals, actions and
-- day results stay behind consent: the table policies keep private.family_can_see unchanged.

-- 1. Who may see a member's day % and quiet days: anyone in their current family in that Space,
--    while the member is active there. No consent needed.
create function private.family_sees_day(p_user uuid, p_space uuid)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select private.shares_family(p_user, p_space)
     and exists (select 1 from public.memberships
                  where space_id = p_space and user_id = p_user and status = 'active')
$$;
revoke all on function private.family_sees_day(uuid, uuid) from public, anon;
grant execute on function private.family_sees_day(uuid, uuid) to authenticated;

-- 2. The four functions that show the family's %: Today's family and buddy card (my_day), Family space
--    (family_space: each member's %, quiet days and the family's week %), the nudge's "quiet" check
--    (nudge_family_member) and the weekly story's family average (my_weekly_story). In each, every
--    consent check is about the % or quiet days, never the task list; their bodies are kept as they are.
do $$
declare
  f regprocedure;
  def text;
begin
  foreach f in array array[
    'public.my_day(uuid)'::regprocedure,
    'public.family_space(uuid)'::regprocedure,
    'public.nudge_family_member(uuid,uuid)'::regprocedure,
    'public.my_weekly_story(uuid)'::regprocedure]
  loop
    def := pg_get_functiondef(f);
    if def !~ 'private\.family_can_see\(' then
      raise exception 'FAMILY-PCT: % has no family consent check to replace', f;
    end if;
    def := regexp_replace(def, 'private\.family_can_see\(', 'private.family_sees_day(', 'g');
    execute def;
  end loop;
end $$;
