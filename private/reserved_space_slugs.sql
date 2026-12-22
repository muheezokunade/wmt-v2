-- private.reserved_space_slugs()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221480000_mt08_reserved_slugs.sql

CREATE OR REPLACE FUNCTION private.reserved_space_slugs()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select array[
    'about', 'account', 'accounts', 'admin', 'api', 'app', 'assets', 'auth', 'billing', 'blog', 'cdn', 'contact',
    'dashboard', 'dev', 'docs', 'donate', 'eao', 'educate-an-orphan', 'email', 'files', 'ftp', 'go', 'help', 'home',
    'id', 'img', 'info', 'join', 'legal', 'live', 'login', 'mail', 'media', 'mx', 'news', 'notify', 'ns1', 'ns2',
    'official', 'old', 'pay', 'payments', 'platform', 'preview', 'privacy', 'prod', 'production', 'quran', 'root',
    'security', 'shop', 'signin', 'signup', 'smtp', 'spaces', 'sso', 'staff', 'staging', 'static', 'status', 'store',
    'support', 'system', 'team', 'terms', 'test', 'verify', 'web', 'webmail', 'wemovetomorrow', 'wmt-admin',
    'wmt-support', 'www'
  ]
$function$;
