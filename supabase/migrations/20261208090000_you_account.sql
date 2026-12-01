-- G-10: You. Download my data, and delete my account (07 App Spec C18; 01 Engineering Design 11:
-- "Members can download all their data and delete their account from You").
--
--   - export_my_data(): the signed-in member's own rows as JSON, table by table. Tables that
--     another task adds later (goals, billing ...) are included once they exist.
--   - request_account_deletion(): marks the account. The account-deletion job then deletes the
--     member's files from R2 and the account itself (scripts/accounts/delete.sh), the way the
--     retention job does (F-14): R2 first, then the rows.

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
