-- FREE-NAME (#27, the Reviewer, 23 Dec): no two accounts have the same name, and with 200 newcomers in one night many will
-- be told theirs is taken. The welcome offers one that's free. Changes nothing: the save still checks the name itself.
create function public.free_name(p_name text default null) returns jsonb
  language plpgsql stable security definer set search_path = ''
as $$
declare
  v_me uuid := private.current_user_id();
  v_name text := regexp_replace(btrim(left(p_name, 40)), '\s+', ' ', 'g');
  v_taken text[];
  v_try text;
begin
  if v_me is null then raise exception 'not signed in' using errcode = '42501'; end if;
  -- No name given: the one they saved their place with, which joining leaves out if somebody has it already (350000).
  if p_name is null then
    select btrim(left(btrim(r.first_name), 40)) into v_name
      from public.website_registrations r
      join auth.users u on r.email = lower(btrim(u.email)) and u.email_confirmed_at is not null
     where u.id = v_me and btrim(r.first_name) <> ''
     order by r.created_at desc limit 1;
  end if;
  if private.name_key(v_name) is null then return null; end if;

  select coalesce(array_agg(private.name_key(p.first_name)), '{}') into v_taken from public.profiles p where p.id <> v_me and p.first_name is not null;
  if private.name_key(v_name) <> all (v_taken) then return jsonb_build_object('name', v_name, 'free', v_name); end if;
  for n in 2..999 loop
    v_try := btrim(left(v_name, 39 - length(n::text))) || ' ' || n;
    if private.name_key(v_try) <> all (v_taken) then return jsonb_build_object('name', v_name, 'free', v_try); end if;
  end loop;
  return jsonb_build_object('name', v_name, 'free', null);
end
$$;
comment on function public.free_name(text) is 'FREE-NAME: the name asked for (or the one on their saved place) and the nearest free one: "Fatima", then "Fatima 2". Never says whose a name is.';
revoke all on function public.free_name(text) from public, anon;
grant execute on function public.free_name(text) to authenticated;
