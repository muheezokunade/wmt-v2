-- MT-08 (#27, 17 Dec): names no Space may have, because each Space will have its own address,
-- <slug>.wemovetomorrow.com. The same list is in workers/shared/spaceHost.ts; src/lib/spaceHost.test.ts keeps them equal.
-- Only a new Space or a changed slug is checked, so a Space that has one already keeps it. Nothing else changes.
create function private.reserved_space_slugs()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'about', 'account', 'accounts', 'admin', 'api', 'app', 'assets', 'auth', 'billing', 'blog', 'cdn', 'contact',
    'dashboard', 'dev', 'docs', 'donate', 'eao', 'educate-an-orphan', 'email', 'files', 'ftp', 'go', 'help', 'home',
    'id', 'img', 'info', 'join', 'legal', 'live', 'login', 'mail', 'media', 'mx', 'news', 'notify', 'ns1', 'ns2',
    'official', 'old', 'pay', 'payments', 'platform', 'preview', 'privacy', 'prod', 'production', 'quran', 'root',
    'security', 'shop', 'signin', 'signup', 'smtp', 'spaces', 'sso', 'staff', 'staging', 'static', 'status', 'store',
    'support', 'system', 'team', 'terms', 'test', 'verify', 'web', 'webmail', 'wemovetomorrow', 'wmt-admin',
    'wmt-support', 'www'
  ]
$$;

create function private.spaces_slug_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' or new.slug is distinct from old.slug)
     and (new.slug = any (private.reserved_space_slugs()) or new.slug like 'xn--%') then
    raise exception 'slug_reserved' using errcode = 'P0001', detail = new.slug;
  end if;
  return new;
end;
$$;
create trigger spaces_slug_guard before insert or update of slug on public.spaces
  for each row execute function private.spaces_slug_guard();
revoke execute on function private.reserved_space_slugs(), private.spaces_slug_guard() from public, anon, authenticated;
