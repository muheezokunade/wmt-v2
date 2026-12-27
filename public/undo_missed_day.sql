-- public.undo_missed_day(p_space uuid, p_user uuid, p_day date, p_reason text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222060000_undo_missed_day.sql
--   20270222670000_undo_tells_buddy.sql
--   20270222895000_sync_later.sql

CREATE OR REPLACE FUNCTION public.undo_missed_day(p_space uuid, p_user uuid, p_day date, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_admin uuid := private.current_user_id();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_batch uuid := gen_random_uuid();
  v_kept date[];
  v_owed uuid[];
begin
  perform private.require_admin(p_space);
  if p_user = v_admin then raise exception 'own_day' using errcode = '42501'; end if;
  if not exists (select 1 from public.memberships where space_id = p_space and user_id = p_user) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if char_length(v_reason) < 10 then raise exception 'reason_too_short' using errcode = '22023'; end if;
  if char_length(v_reason) > 500 then raise exception 'reason_too_long' using errcode = '22023'; end if;
  perform private.lock_member_day(p_space, p_user, p_day);
  if not exists (select 1 from public.day_results where space_id = p_space and user_id = p_user and day = p_day and status = 'missed') then
    raise exception 'not_missed' using errcode = 'P0001';
  end if;
  if p_day < private.member_date(p_space, p_user) - 31 then raise exception 'too_old' using errcode = 'P0001'; end if;
  if exists (select 1 from public.pardon_requests where space_id = p_space and member_id = p_user and day = p_day and status = 'open') then
    raise exception 'pardon_open' using errcode = 'P0001';
  end if;

  -- UNDO-TELLS-BUDDY: the buddy notes nobody had sent yet, for this day and the ones that may come undone with it.
  select coalesce(array_agg(i.id), '{}') into v_owed from public.miss_items i
   where i.space_id = p_space and i.day >= p_day and i.kind = 'buddy_note' and i.status = 'open';

  v_kept := private.undo_day(p_space, p_user, p_day, v_reason, v_admin, v_batch, false);

  perform private.tell_days_cleared(p_space,
    (select coalesce(jsonb_agg(jsonb_build_object('user', u.user_id, 'day', u.day)), '[]'::jsonb)
       from public.missed_day_undos u where u.space_id = p_space and u.batch = v_batch),
    v_owed, v_batch::text);

  return jsonb_build_object('kept_own', (select coalesce(jsonb_agg(distinct k), '[]'::jsonb) from unnest(v_kept) k), 'undone', (
    select jsonb_agg(jsonb_build_object('user_id', u.user_id, 'first_name', p.first_name, 'day', u.day, 'followed', u.followed) order by u.followed, u.day, p.first_name)
      from public.missed_day_undos u join public.profiles p on p.id = u.user_id
     where u.space_id = p_space and u.batch = v_batch));
end;
$function$;
