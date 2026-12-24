-- One-off (Muheez, 24 Dec): three moved members came over with nothing to call them, because the old app had none to show.
-- Fills in what he calls them; each can change it later. What is filled in can't be read here: each is locked, and only
-- opens with what that member's own record holds. It changes nothing unless it fits exactly the three it is for.
begin;
do $$
declare
  v_locked text[] := array['ww0ECQMCq711O7jhFNti0jcBzgXBLCYcJLzJmRnJgyeR2zn5aVT4GVzbpqskmQpaEYAMK9d6KQ8ATSslMmNGxjrN/dimh2A2','ww0ECQMCklT5kTDlYbNr0jkBQrFfR8gCRyhXwEmsgRuJrMUAgAuItYtral/8mf74/FbSi/SjxK8e8F28xSX6/HHVrjHjMlFyHGY=','ww0ECQMC67sbl+Y4wQFr0jgBK3/7ftkXX4LUI6QAEZdhN1oHcTVdVUfoeDHNceMfcGohQh1Wp23Utf4YVU+b4NJ+9tPLUK9Cnw=='];
  r record;
  v_one text;
  v_open text;
  v_done int := 0;
begin
  for r in select u.id, lower(u.email) as own from auth.users u
             join public.profiles p on p.id = u.id
             join public.memberships m on m.user_id = u.id and m.space_id = (select id from public.spaces where slug = 'wmt')
            where nullif(btrim(p.first_name), '') is null and m.status = 'active' and m.role = 'member' loop
    foreach v_one in array v_locked loop
      begin
        v_open := extensions.pgp_sym_decrypt(decode(v_one, 'base64'), r.own);
      exception when others then
        v_open := null;
      end;
      if v_open is not null then
        update public.profiles set first_name = v_open where id = r.id and nullif(btrim(first_name), '') is null;
        v_done := v_done + 1;
      end if;
    end loop;
  end loop;
  if v_done <> 3 then raise exception 'expected three: nothing changed'; end if;
end $$;
select 3 as filled_in, (select count(*) from public.profiles p join public.memberships m on m.user_id = p.id
  where m.space_id = (select id from public.spaces where slug = 'wmt') and m.status = 'active' and nullif(btrim(p.first_name), '') is null) as still_without;
commit;
