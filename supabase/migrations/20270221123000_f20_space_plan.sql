-- F-20 / F-12 (#273, #265): a Space added after launch can sell memberships. Test keys and local tests
-- only; nobody already on a plan changes price.
--
-- 1. A Space created with a fee gets a plan at once. plan_from_settings only ran on update, so a Space
--    added after launch had no plan and its checkout raised no_plan. It now runs on insert too.
-- 2. A new plan from a fee or trial change keeps the currency of the Space's latest plan (NGN when it
--    has none). It went back to the column default, NGN, every time.
-- 3. A Space that already charges a fee but has no active plan gets one from its settings.
--
-- Selling in more than one currency (one Paystack account per environment) is out of scope: F-12.

create or replace function private.plan_from_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_last public.member_plans;
begin
  if tg_op = 'UPDATE' and new.membership_fee_kobo is not distinct from old.membership_fee_kobo
     and new.trial_days is not distinct from old.trial_days then
    return new;
  end if;
  select * into v_last from public.member_plans where space_id = new.space_id order by created_at desc limit 1;
  -- A new Space with no fee sells nothing yet: no plan until the owner sets one.
  if tg_op = 'INSERT' and (new.membership_fee_kobo = 0 or v_last.id is not null) then
    return new;
  end if;
  update public.member_plans set active = false where space_id = new.space_id and active;
  insert into public.member_plans (space_id, name, amount_kobo, currency, interval_months, trial_days)
  values (new.space_id, coalesce(v_last.name, 'Membership'), new.membership_fee_kobo, coalesce(v_last.currency, 'NGN'), 1,
          new.trial_days);
  return new;
end;
$$;
drop trigger space_settings_plan on public.space_settings;
create trigger space_settings_plan after insert or update of membership_fee_kobo, trial_days on public.space_settings
  for each row execute function private.plan_from_settings();

-- 3. Spaces that already charge a fee but have no active plan (added after launch): one plan each.
insert into public.member_plans (space_id, name, amount_kobo, currency, interval_months, trial_days)
select ss.space_id, coalesce(last.name, 'Membership'), ss.membership_fee_kobo, coalesce(last.currency, 'NGN'), 1, ss.trial_days
  from public.space_settings ss
  left join lateral (select p.name, p.currency from public.member_plans p where p.space_id = ss.space_id
                      order by p.created_at desc limit 1) last on true
 where ss.membership_fee_kobo > 0
   and not exists (select 1 from public.member_plans p where p.space_id = ss.space_id and p.active);

revoke execute on function private.plan_from_settings() from public, anon, authenticated;
