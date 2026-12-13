-- F-10 (#263): owners and admins must pass a second factor (TOTP) before they act as owner or admin.
--
-- Supabase Auth puts the assurance level in the sign-in token: aal1 after an email code alone,
-- aal2 after a TOTP code as well. private.has_role is where every RLS policy and admin function
-- asks "is this person an owner or admin here?", so the check goes there: without aal2 an owner
-- or admin counts as a plain member (their own day keeps working; admin actions are refused).
-- Moderators, mentors and members are unchanged.
--
-- Recovery (lost phone): docs/security/f10-admin-mfa.md.

-- Every token Supabase Auth issues carries aal. A token with no aal at all can only have been minted
-- with the project's JWT secret, which already gives service_role, or come from SQL run by the
-- database owner (migrations, tests); those keep working as before.
create function private.mfa_verified() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal', 'aal2') = 'aal2'
$$;

create or replace function private.has_role(p_space_id uuid, p_roles public.space_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
     where m.space_id = p_space_id
       and m.user_id = private.current_user_id()
       and m.status = 'active'
       and case when m.role in ('owner', 'admin') and not private.mfa_verified()
                then 'member' = any (p_roles)
                else m.role = any (p_roles) end
  )
$$;

-- The one policy that checked owner/admin without has_role: the cross-Space Paystack report.
drop policy payment_reconciliations_select on public.payment_reconciliations;
create policy payment_reconciliations_select on public.payment_reconciliations for select to authenticated
  using (private.mfa_verified() and exists (select 1 from public.memberships m
                  where m.user_id = (select private.current_user_id()) and m.status = 'active' and m.role in ('owner', 'admin')));

revoke execute on function private.mfa_verified() from public, anon;
grant execute on function private.mfa_verified() to authenticated;
