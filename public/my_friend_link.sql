-- public.my_friend_link(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221820000_invite_1_friend_invites.sql

CREATE OR REPLACE FUNCTION public.my_friend_link(p_space uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_code text;
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not coalesce((select friend_invites from public.space_settings where space_id = p_space), false) then
    raise exception 'friend_invites_off' using errcode = '42501';
  end if;
  select code into v_code from public.friend_codes where space_id = p_space and user_id = v_user;
  if v_code is not null then return v_code; end if;
  for attempt in 1..8 loop
    v_bytes := extensions.gen_random_bytes(8);
    v_code := '';
    for i in 0..7 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    begin
      insert into public.friend_codes (space_id, user_id, code) values (p_space, v_user, v_code);
      return v_code;
    exception when unique_violation then
      -- Her row made by a second tab at the same moment: use it. A clash with someone else's code: try again.
      select code into v_code from public.friend_codes where space_id = p_space and user_id = v_user;
      if v_code is not null then return v_code; end if;
    end;
  end loop;
  raise exception 'no_code' using errcode = 'P0001';
end;
$function$;
