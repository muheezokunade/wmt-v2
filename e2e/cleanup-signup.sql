-- Removes the sign-up test member's invite (and anything left of a test sign-up older than a day).
\if :{?code}
  delete from public.invites where code = :'code';
\endif
delete from public.invites where code like 'qa-signup-%' and created_at < now() - interval '1 day';
