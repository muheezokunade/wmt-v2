-- WHATSAPP-NUMBERS (Reviewer, #830 27 Dec 08:18; Muheez asked for members' WhatsApp numbers in Admin). The place was there
-- (Admin › Members › a member › "Show WhatsApp number"), but almost nobody had a number behind it: the move never brought
-- them over, and it didn't look at the number people give on the Join form.
--
-- * private.moved_whatsapp: numbers moved from the old app (person, number in international form, where it came from,
--   when). No app role can read or write it; it goes with the account (deleting the account deletes the profile, and
--   this row with it); it's in the member's own data export, as their other contact details are.
-- * member_whatsapp looks in this order: the confirmed number; the one given on the Join form, matched by the account's
--   email; the moved one. The admin limit and the log stay exactly as they were.
-- * A moved or Join-form number never counts as a yes to WhatsApp reminders: nothing that sends reads either. Sending
--   reads only whatsapp_contacts, confirmed and not stopped, as before (tested).
-- * Loading them is a go-live step, `numbers` (scripts/migration/numbers.sql), with a dry run first.

-- 1. A number as people write it, in international form; null when none can be read. As whatsapp_start reads one, and
-- the shapes the old app holds (Reviewer, 08:25): 080… (eleven digits) and the same ten digits without the 0 become
-- +234…, as do 234… and +234 (0) 80…. Two numbers in one box ("0803… / 0809… (WhatsApp)"): the one marked WhatsApp,
-- else the first that can be read.
create function private.whatsapp_e164(p_phone text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_parts text[] := regexp_split_to_array(coalesce(p_phone, ''), '\s*([/,;|&\n]|\mor\M|\mand\M)\s*', 'i');
  v_try text[];
  v_part text;
  v text;
begin
  v_try := array(select x from unnest(v_parts) x where x ~* 'whats\s*app') || v_parts;   -- the marked one first
  foreach v_part in array v_try loop
    v := regexp_replace(v_part, '[^0-9+]', '', 'g');              -- spaces, brackets, dashes, words
    v := left(v, 1) || replace(substr(v, 2), '+', '');           -- a plus only at the start
    if v ~ '^00' then v := '+' || substr(v, 3); end if;
    if v ~ '^\+?2340[789][01][0-9]{8}$' then v := '+234' || right(v, 10); end if;   -- +234 (0) 803…
    if v ~ '^0[789][01][0-9]{8}$' then v := '+234' || substr(v, 2); end if;         -- 0803… as Nigerians write it
    if v ~ '^[789][01][0-9]{8}$' then v := '+234' || v; end if;                     -- the same without the 0
    if v ~ '^234[789][01][0-9]{8}$' then v := '+' || v; end if;                     -- 234803… without the plus
    if v ~ '^\+[1-9][0-9]{7,14}$' then return v; end if;
  end loop;
  return null;
end;
$$;
revoke all on function private.whatsapp_e164(text) from public, anon, authenticated;

-- 2. Numbers moved from the old app.
create table private.moved_whatsapp (
  user_id  uuid primary key references public.profiles (id) on delete cascade,
  phone    text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  source   text not null check (source in ('old_app_whatsapp', 'old_app_onboarding_phone', 'old_app_profile_phone')),
  moved_at timestamptz not null default now()
);
comment on table private.moved_whatsapp is
  'WHATSAPP-NUMBERS: numbers moved from the old app, for admins to see (member_whatsapp). Never a yes to WhatsApp reminders: nothing that sends reads this.';
alter table private.moved_whatsapp enable row level security;
revoke all on private.moved_whatsapp from public, anon, authenticated, service_role;

-- 3. member_whatsapp: the confirmed number, then the Join form's, then the moved one. Patched from the live body: only
-- where the number is read changes.
do $$
declare
  f regprocedure := 'public.member_whatsapp(uuid, uuid)'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_mark text := $m$  select c.phone into v_phone from public.whatsapp_contacts c
   where c.user_id = p_user and c.verified_at is not null and c.stopped_at is null
   order by c.verified_at desc limit 1;
$m$;
  v_new text;
begin
  v_new := replace(v_old, v_mark, v_mark || $n$  -- WHATSAPP-NUMBERS: else the number given on the Join form (matched by the account's email), else the moved one.
  if v_phone is null then
    select private.whatsapp_e164(r.whatsapp) into v_phone
      from public.website_registrations r join auth.users u on lower(u.email) = lower(r.email)
     where u.id = p_user and r.space_id = p_space and private.whatsapp_e164(r.whatsapp) is not null
     order by r.created_at desc limit 1;
  end if;
  if v_phone is null then
    select w.phone into v_phone from private.moved_whatsapp w where w.user_id = p_user;
  end if;
$n$);
  if v_new = v_old then raise exception 'WHATSAPP-NUMBERS: public.member_whatsapp has changed; update this migration'; end if;
  execute v_new;
end $$;

-- 4. The member's own data export carries a moved number, as it carries their other contact details.
do $$
declare
  f regprocedure := 'public.export_my_data()'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_mark text := $m$  v_out := v_out || jsonb_build_object('missed_day_undos', ($m$;
  v_new text;
begin
  v_new := replace(v_old, v_mark, $n$  -- WHATSAPP-NUMBERS: a number moved from the old app.
  v_out := v_out || jsonb_build_object('moved_whatsapp', (
    select coalesce(jsonb_agg(jsonb_build_object('phone', w.phone, 'source', w.source, 'moved_at', w.moved_at)), '[]'::jsonb)
      from private.moved_whatsapp w where w.user_id = v_user));
$n$ || v_mark);
  if v_new = v_old then raise exception 'WHATSAPP-NUMBERS: public.export_my_data has changed; update this migration'; end if;
  execute v_new;
end $$;
