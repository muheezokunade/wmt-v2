-- public.save_money_entry(p_space uuid, p_id uuid, p_kind text, p_amount_kobo bigint, p_category text, p_note text, p_date date)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270102090000_money.sql

CREATE OR REPLACE FUNCTION public.save_money_entry(p_space uuid, p_id uuid, p_kind text, p_amount_kobo bigint, p_category text, p_note text, p_date date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_money(p_space) then raise exception 'money_not_available' using errcode = '42501'; end if;
  if p_date > (private.rules_now() at time zone private.member_time_zone(p_space,u))::date then
    raise exception 'money_date_future' using errcode = '22023';
  end if;
  insert into public.money_entries (id,space_id,user_id,kind,amount_kobo,category,note,entry_on)
  values (p_id,p_space,u,p_kind,p_amount_kobo,btrim(p_category),btrim(coalesce(p_note,'')),p_date)
  on conflict (id) do update set kind = excluded.kind, amount_kobo = excluded.amount_kobo, category = excluded.category,
    note = excluded.note, entry_on = excluded.entry_on
    where money_entries.space_id = p_space and money_entries.user_id = u;
  if not found then raise exception 'money_entry_not_available' using errcode = '42501'; end if;
end $function$;
