-- private.space_fee_guard()
-- Can run it: only other database functions
-- Trigger: space_settings_fee_guard on space_settings
-- Migrations that create or patch it:
--   20270221520000_mt01_create_space.sql

CREATE OR REPLACE FUNCTION private.space_fee_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.spaces;
begin
  select * into s from public.spaces where id = new.space_id;
  if new.membership_fee_kobo > 0 and (tg_op = 'INSERT' or new.membership_fee_kobo is distinct from old.membership_fee_kobo)
     and s.charging <> 'allowed' then
    raise exception 'charging_not_allowed' using errcode = '42501';
  end if;
  if s.slug = 'wmt' then return new; end if;
  if new.membership_fee_kobo > 0 then
    update public.spaces set takes_donations = true where id = s.id and not takes_donations;
  elsif tg_op = 'UPDATE' and old.membership_fee_kobo > 0 then
    update public.spaces set takes_donations = false where id = s.id;
    new.miss_pledge_kobo := null;
    update public.miss_items set status = 'void', voided_at = now() where space_id = s.id and kind = 'donation' and status = 'open';
  elsif new.miss_pledge_kobo is not null and not s.takes_donations then
    raise exception 'donations_off' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;
