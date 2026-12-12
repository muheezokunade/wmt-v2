-- Queue item 7: the one-use, one-day invite for the fresh sign-up member (e2e/setup-signup.mjs).
-- psql -v code=<invite code> -f e2e/setup-signup.sql. STAGING ONLY (the workflow refuses production).
\if :{?code}
\else
  \echo 'Pass -v code=<invite code>'
  \quit
\endif
insert into public.invites (space_id, code, max_uses, expires_at)
select id, :'code', 1, now() + interval '1 day' from public.spaces where slug = 'wmt';
