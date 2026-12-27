-- Undo WHATSAPP-NUMBERS (20270222897500) by itself: an admin sees only a confirmed number again, Download my data no
-- longer lists a moved number, and the moved numbers are deleted with their table. The Join form's numbers stay where they
-- were (website_registrations); nothing that sends ever read either, so reminders don't change.
-- Run as one transaction. It stops, changing nothing, if a later update has changed these functions since.
begin;

do $undo$
declare
  v_old text;
  v_new text;
begin
  v_old := pg_get_functiondef('public.member_whatsapp(uuid, uuid)'::regprocedure);
  v_new := replace(v_old, $n$  -- WHATSAPP-NUMBERS: else the number given on the Join form (matched by the account's email), else the moved one.
  if v_phone is null then
    select private.whatsapp_e164(r.whatsapp) into v_phone
      from public.website_registrations r join auth.users u on lower(u.email) = lower(r.email)
     where u.id = p_user and r.space_id = p_space and private.whatsapp_e164(r.whatsapp) is not null
     order by r.created_at desc limit 1;
  end if;
  if v_phone is null then
    select w.phone into v_phone from private.moved_whatsapp w where w.user_id = p_user;
  end if;
$n$, '');
  if v_new = v_old then raise exception 'undo WHATSAPP-NUMBERS: public.member_whatsapp has changed since; undo by hand'; end if;
  execute v_new;

  v_old := pg_get_functiondef('public.export_my_data()'::regprocedure);
  v_new := replace(v_old, $n$  -- WHATSAPP-NUMBERS: a number moved from the old app.
  v_out := v_out || jsonb_build_object('moved_whatsapp', (
    select coalesce(jsonb_agg(jsonb_build_object('phone', w.phone, 'source', w.source, 'moved_at', w.moved_at)), '[]'::jsonb)
      from private.moved_whatsapp w where w.user_id = v_user));
$n$, '');
  if v_new = v_old then raise exception 'undo WHATSAPP-NUMBERS: public.export_my_data has changed since; undo by hand'; end if;
  execute v_new;
end $undo$;

drop table private.moved_whatsapp;
drop function private.whatsapp_e164(text);

commit;
