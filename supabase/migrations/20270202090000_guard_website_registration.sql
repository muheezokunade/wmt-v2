-- G-14 follow-up: unauthenticated registration goes through the rate-limited Worker.
revoke execute on function public.register_website_season(text,text,text,text,text[])
  from public, anon, authenticated;
grant execute on function public.register_website_season(text,text,text,text,text[])
  to service_role;
