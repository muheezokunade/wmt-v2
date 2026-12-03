-- G-10: You. Download my data, and delete my account (07 App Spec C18; 01 Engineering Design 11:
-- "Members can download all their data and delete their account from You").
--
--   - export_my_data(): the signed-in member's own rows as JSON, table by table. Tables that
--     another task adds later (goals, billing ...) are included once they exist.
--   - request_account_deletion(): marks the account. The account-deletion job then deletes the
--     member's files from R2 and the account itself (scripts/accounts/delete.sh), the way the
--     retention job does (F-14): R2 first, then the rows.
--   - DEC-32: payment records (payments, invoices, subscriptions, refunds) are not deleted with
--     the account. They are kept for 6 years from the payment date with the person removed
--     (user_id set to null; the billing email and saved cards go with the account), then the
--     nightly job deletes them.
--   - DEC-33: Brother/Sister is set when a member joins; after that only the Space's owner or an
--     admin can change it (audited), and a buddy pair it would make mixed ends.

alter table public.profiles add column deletion_requested_at timestamptz;

-- The member's own data: table name -> rows, plus what each table holds. Only rows that belong
-- to the signed-in member; nothing about other members except their own buddy pairs.
create function public.export_my_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_out jsonb := jsonb_build_object('exported_at', now(), 'account_id', v_user);
  v_rows jsonb;
  v_item record;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  -- (table, the condition that makes a row the member's own)
  for v_item in
    select * from (values
      ('profiles',             'id = $1'),
      ('memberships',          'user_id = $1'),
      ('goals',                'owner_id = $1'),
      ('tasks',                'owner_id = $1'),
      ('buddy_family_members', 'user_id = $1'),
      ('buddy_pairs',          'member_a = $1 or member_b = $1'),
      ('files',                'owner_id = $1'),
      ('billing_customers',    'user_id = $1'),
      ('subscriptions',        'user_id = $1'),
      ('invoices',             'user_id = $1'),
      ('payments',             'user_id = $1')
    ) as t(tbl, own)
  loop
    continue when to_regclass('public.' || v_item.tbl) is null;   -- not built yet
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where %s', v_item.tbl, v_item.own)
      into v_rows using v_user;
    v_out := v_out || jsonb_build_object(v_item.tbl, v_rows);
  end loop;
  -- Saved cards (payment_methods) are left out: their authorization codes are never exported.
  return v_out;
end;
$$;

-- Asks for the account to be deleted. The job does the deleting; until then the app treats the
-- account as gone (it signs the member out and won't let them back in).
create function public.request_account_deletion()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  update public.profiles set deletion_requested_at = coalesce(deletion_requested_at, now()) where id = v_user;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (null, v_user, 'account.deletion_requested', 'profiles', v_user, '{}'::jsonb);
end;
$$;

-- For the job: accounts waiting to be deleted, and their files in R2.
create function private.accounts_due_for_deletion(p_limit integer default 50)
returns table (user_id uuid, requested_at timestamptz)
language sql
stable
set search_path = ''
as $$
  select id, deletion_requested_at from public.profiles
   where deletion_requested_at is not null
   order by deletion_requested_at
   limit greatest(1, least(p_limit, 500))
$$;

create function private.account_files(p_user uuid)
returns table (id uuid, r2_key text)
language sql
stable
set search_path = ''
as $$
  select id, r2_key from public.files where owner_id = p_user
$$;

-- Deletes the account once its files are gone from R2. Everything that belongs to the member
-- goes with it (foreign keys cascade from auth.users and profiles). The audit log keeps one
-- line with no personal details.
create function private.delete_account(p_user uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles where id = p_user and deletion_requested_at is not null) then
    return false;
  end if;
  if exists (select 1 from public.files where owner_id = p_user) then
    raise exception 'files_still_in_r2';
  end if;
  -- DEC-32: a live membership ends; the payment records stay, without the person (the foreign
  -- keys set user_id to null). Raw Paystack webhooks about them lose the email and card details.
  update public.subscriptions set status = 'ended', ended_at = coalesce(ended_at, now()), cancel_at_period_end = false
   where user_id = p_user and status not in ('cancelled', 'ended');
  -- Saved cards and the billing email go now, unlinked first: left to the cascade, a membership
  -- row would be re-checked while it still pointed at a card being deleted.
  update public.subscriptions set payment_method_id = null where user_id = p_user and payment_method_id is not null;
  update public.payments set payment_method_id = null where user_id = p_user and payment_method_id is not null;
  update public.webhook_events w
     set payload = jsonb_build_object('event', w.event, 'scrubbed', true,
                                      'reference', w.payload #>> '{data,reference}',
                                      'amount', w.payload #> '{data,amount}', 'status', w.payload #>> '{data,status}')
   where w.payload #>> '{data,reference}' in (select reference from public.payments where user_id = p_user)
      or lower(w.payload #>> '{data,customer,email}') in (select lower(email) from public.billing_customers where user_id = p_user)
      or lower(w.payload #>> '{data,customer,email}') = (select lower(email) from auth.users where id = p_user);
  delete from public.billing_customers where user_id = p_user;   -- with their saved cards
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (null, null, 'account.deleted', 'profiles', p_user, '{}'::jsonb);
  delete from auth.users where id = p_user;
  return true;
end;
$$;

-- The job removes each file's row after deleting its object (so a row is never left pointing at
-- nothing for long).
create function private.forget_file(p_file uuid)
returns void
language sql
set search_path = ''
as $$
  delete from public.files where id = p_file
$$;

revoke execute on function public.export_my_data(), public.request_account_deletion() from public, anon;
grant execute on function public.export_my_data(), public.request_account_deletion() to authenticated;
revoke execute on function private.accounts_due_for_deletion(integer), private.account_files(uuid),
  private.delete_account(uuid), private.forget_file(uuid) from public, anon, authenticated;

-- DEC-32: payment records outlive the account, without the person ------------------------------
alter table public.subscriptions alter column user_id drop not null;
alter table public.invoices alter column user_id drop not null;
alter table public.payments alter column user_id drop not null;
alter table public.subscriptions drop constraint subscriptions_user_id_fkey,
  add constraint subscriptions_user_id_fkey foreign key (user_id) references public.profiles (id) on delete set null;
alter table public.invoices drop constraint invoices_user_id_fkey,
  add constraint invoices_user_id_fkey foreign key (user_id) references public.profiles (id) on delete set null;
alter table public.payments drop constraint payments_user_id_fkey,
  add constraint payments_user_id_fkey foreign key (user_id) references public.profiles (id) on delete set null;

-- The payment guard (PAY-01) still fixes every field, except that the person may be removed.
create or replace function private.payments_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.amount_kobo <> old.amount_kobo or new.reference <> old.reference
     or (new.user_id is distinct from old.user_id and new.user_id is not null)
     or new.space_id <> old.space_id or new.currency <> old.currency then
    raise exception 'payment_fields_are_fixed' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Payment records older than 6 years (from the payment date; an unpaid record from when it was
-- made): refunds and payments, then invoices and finished memberships nothing newer points at.
-- p_delete false only counts them (the nightly job's dry run). Returns the counts.
create function private.expire_payment_records(p_delete boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cutoff timestamptz := private.rules_now() - interval '6 years';
  v_payments uuid[];
  v_invoices uuid[];
  v_subscriptions uuid[];
  v_refunds integer;
begin
  select coalesce(array_agg(id), '{}') into v_payments
    from public.payments where coalesce(paid_at, created_at) < v_cutoff;
  select coalesce(array_agg(i.id), '{}') into v_invoices
    from public.invoices i
   where coalesce(i.paid_at, i.created_at) < v_cutoff
     and not exists (select 1 from public.payments p where p.invoice_id = i.id and p.id <> all (v_payments));
  select coalesce(array_agg(s.id), '{}') into v_subscriptions
    from public.subscriptions s
   where s.status in ('cancelled', 'ended') and coalesce(s.ended_at, s.cancelled_at, s.updated_at) < v_cutoff
     and not exists (select 1 from public.invoices i where i.subscription_id = s.id and i.id <> all (v_invoices));
  select count(*) into v_refunds from public.refunds where payment_id = any (v_payments);

  if p_delete then
    delete from public.refunds where payment_id = any (v_payments);
    delete from public.payments where id = any (v_payments);
    delete from public.invoices where id = any (v_invoices);
    delete from public.subscriptions where id = any (v_subscriptions);
    if cardinality(v_payments) + cardinality(v_invoices) + cardinality(v_subscriptions) > 0 then
      insert into public.audit_log (space_id, actor_id, action, target_table, details)
      values (null, null, 'payments.expired', 'payments',
              jsonb_build_object('payments', cardinality(v_payments), 'refunds', v_refunds,
                                 'invoices', cardinality(v_invoices), 'subscriptions', cardinality(v_subscriptions)));
    end if;
  end if;
  return jsonb_build_object('payments', cardinality(v_payments), 'refunds', v_refunds,
                            'invoices', cardinality(v_invoices), 'subscriptions', cardinality(v_subscriptions),
                            'deleted', p_delete);
end;
$$;

-- DEC-33: Brother/Sister ---------------------------------------------------------------------
-- Members set it once when they join (it starts empty). After that it changes only through
-- set_member_gender(), which an owner or admin calls.
create function private.profiles_gender_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.gender is not null and new.gender is distinct from old.gender
     and coalesce(current_setting('wmt.gender_change', true), '') <> 'on' then
    raise exception 'gender_set_by_admin' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger profiles_gender_guard before update of gender on public.profiles
  for each row execute function private.profiles_gender_guard();

-- An owner or admin changes a member's Brother/Sister. Any buddy pair this would make mixed
-- (DEC-25) ends today, member's time. Both are in the audit log. Returns how many pairs ended.
create function public.set_member_gender(p_space uuid, p_user uuid, p_gender text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old text;
  v_today date := private.member_today(p_user);
  v_pair record;
  v_ended integer := 0;
begin
  if not private.has_role(p_space, '{owner,admin}') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active') then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;
  if p_gender not in ('brother', 'sister') then
    raise exception 'invalid_gender' using errcode = '22023';
  end if;
  select gender into v_old from public.profiles where id = p_user;
  if v_old is not distinct from p_gender then
    return 0;
  end if;

  perform set_config('wmt.gender_change', 'on', true);
  update public.profiles set gender = p_gender where id = p_user;
  perform set_config('wmt.gender_change', '', true);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'profile.gender_changed', 'profiles', p_user,
          jsonb_build_object('from', v_old, 'to', p_gender));

  for v_pair in
    select bp.id, bp.space_id, case when bp.member_a = p_user then bp.member_b else bp.member_a end as other
      from public.buddy_pairs bp
      join public.profiles o on o.id = case when bp.member_a = p_user then bp.member_b else bp.member_a end
     where bp.kind = 'buddy' and p_user in (bp.member_a, bp.member_b)
       and (bp.ended_on is null or bp.ended_on > v_today)
       and o.gender is distinct from p_gender
  loop
    update public.buddy_pairs set ended_on = v_today where id = v_pair.id;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (v_pair.space_id, private.current_user_id(), 'buddy_pair.ended', 'buddy_pairs', v_pair.id,
            jsonb_build_object('reason', 'gender_changed', 'members', jsonb_build_array(p_user, v_pair.other)));
    v_ended := v_ended + 1;
  end loop;
  return v_ended;
end;
$$;

revoke execute on function private.expire_payment_records(boolean), private.profiles_gender_guard()
  from public, anon, authenticated;
revoke execute on function public.set_member_gender(uuid, uuid, text) from public, anon;
grant execute on function public.set_member_gender(uuid, uuid, text) to authenticated;
