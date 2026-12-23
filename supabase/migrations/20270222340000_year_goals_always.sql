-- Design 2 (UX Auditor 7949378953; Muheez, 22 Dec): a member can always write, see and change her year goals.
-- Only their share card waits for the `more_share_cards` switch (my_share_cards and the app's Share button).
-- save_year_goals as it stands, without the switch check. Same rules otherwise: her own, signed in, a member,
-- last year to next year on her own clock, up to five goals of 3 to 80 letters. Its grants stay as they are.

create or replace function public.save_year_goals(p_space uuid, p_year integer, p_goals jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := private.current_user_id();
  v_now integer;
begin
  if u is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_a_member' using errcode = '42501'; end if;
  v_now := extract(year from private.member_date(p_space, u))::integer;
  if p_year is null or p_year not between v_now - 1 and v_now + 1 then raise exception 'invalid_year' using errcode = '22023'; end if;
  if p_goals is null or jsonb_typeof(p_goals) <> 'array' or jsonb_array_length(p_goals) > 5 then
    raise exception 'invalid_goals' using errcode = '22023';
  end if;
  if exists (select from jsonb_array_elements(p_goals) g
              where jsonb_typeof(g) <> 'object'
                 or char_length(btrim(coalesce(g ->> 'title', ''))) not between 3 and 80
                 or coalesce(g ->> 'pillar', '') not in ('faith', 'health', 'learning', 'work')) then
    raise exception 'invalid_goals' using errcode = '22023';
  end if;
  -- One save at a time for this member, so two devices can't mix their lists.
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  delete from public.year_goals where space_id = p_space and user_id = u and year = p_year;
  insert into public.year_goals (space_id, user_id, year, position, pillar, title)
  select p_space, u, p_year, n, (g ->> 'pillar')::public.pillar, btrim(g ->> 'title')
    from jsonb_array_elements(p_goals) with ordinality as list (g, n);
end;
$$;
