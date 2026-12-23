-- Read-only, counts only: how the people already on the live app signed in, Google or an email code. It sizes the
-- sign-in emails for 30 December. An account's identities don't tell (the move gives everyone an email one), so this
-- reads how each session was opened. No names or addresses.
begin transaction read only;
with s as (
  select u.id, u.last_sign_in_at is not null as signed_in, split_part(lower(u.email), '@', 2) = 'gmail.com' as gmail,
         exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'google') as google_linked,
         exists (select 1 from auth.sessions x join auth.mfa_amr_claims a on a.session_id = x.id
                  where x.user_id = u.id and a.authentication_method = 'oauth') as by_google,
         exists (select 1 from auth.sessions x join auth.mfa_amr_claims a on a.session_id = x.id
                  where x.user_id = u.id and a.authentication_method in ('otp', 'magiclink', 'email/signup')) as by_code
    from auth.users u
   where exists (select 1 from public.memberships m where m.user_id = u.id)
)
select count(*) as members,
       count(*) filter (where signed_in) as signed_in,
       count(*) filter (where by_google and not by_code) as google_only,
       count(*) filter (where by_code and not by_google) as code_only,
       count(*) filter (where by_google and by_code) as both_ways,
       count(*) filter (where signed_in and not by_google and not by_code) as session_gone,
       count(*) filter (where signed_in and google_linked) as signed_in_with_google_linked,
       count(*) filter (where by_code and not google_linked and gmail) as code_but_gmail,
       count(*) filter (where not signed_in) as not_signed_in,
       count(*) filter (where not signed_in and gmail) as not_signed_in_gmail
  from s;
select a.authentication_method, count(*) as sessions from auth.mfa_amr_claims a group by 1 order by 2 desc;
rollback;
