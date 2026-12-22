-- F-19 (#272): signed-out callers (anon) must not be able to run SECURITY DEFINER functions.
-- A SECURITY DEFINER function runs with its owner's rights, so the only safe default is that
-- members and the service role get it by an explicit grant, and anon never does, unless the
-- function is on the short allow-list below and is meant for the public.
-- Supabase grants anon EXECUTE directly on every new function in public, so a
-- `revoke ... from public` alone (as on revoke_certificate) leaves anon able to call it.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(6);

-- Meant for the public: the certificate check page verifies a code without signing in.
create temp table f19_allow (name text primary key) on commit drop;
insert into f19_allow values ('public.verify_certificate(p_code text)');
-- G-05b: the merch store sells to people without an account. store_catalogue shows what is on sale (nothing while the
-- store is closed); store_order shows one receipt to whoever has its 128-bit code, without the buyer's details.
insert into f19_allow values ('public.store_catalogue()'), ('public.store_order(p_code text)');
-- EVENTS: the public event pages and the home page read published events without signing in, never with the Meet or
-- WhatsApp links (those come only from register_event, which is service_role only).
insert into f19_allow values ('public.public_events(p_limit integer DEFAULT 3)'), ('public.next_event()'), ('public.event_page(p_key text)'), ('public.event_going(p_key text)');
-- M-68: the sign-in screen says whether the invite link it was opened with works, and the group's name; nothing else.
insert into f19_allow values ('public.invite_status(p_code text)');

-- JOIN-SWITCH: whether a season takes sign-ups, for the public Join page. A yes or no, nothing else.
insert into f19_allow values ('public.season_open(p_season text)');

-- JOIN-SWITCH: whether a season takes sign-ups, for the public Join page. A yes or no, nothing else.
insert into f19_allow values ('public.season_open(p_season text)');

create temp view f19_definer as
  select p.oid, n.nspname || '.' || p.proname || '(' || pg_get_function_arguments(p.oid) || ')' as name, n.nspname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where p.prosecdef and n.nspname = 'public';

select is(
  (select coalesce(array_agg(name order by name), '{}') from f19_definer
    where has_function_privilege('anon', oid, 'EXECUTE') and name not in (select name from f19_allow)),
  '{}'::text[],
  'F-19: no SECURITY DEFINER function in public is executable by anon, apart from the allow-list');

select is(
  (select coalesce(array_agg(d.name order by d.name), '{}') from f19_definer d
    where exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   where p.oid = d.oid and a.grantee = 0 and a.privilege_type = 'EXECUTE')
      and d.name not in (select name from f19_allow)),
  '{}'::text[],
  'F-19: no SECURITY DEFINER function in public is executable by PUBLIC, apart from the allow-list');

select ok(not has_function_privilege('anon', 'public.revoke_certificate(uuid)', 'EXECUTE'),
  'F-19: anon cannot call revoke_certificate');

select ok(has_function_privilege('authenticated', 'public.revoke_certificate(uuid)', 'EXECUTE'),
  'F-19: members can still call revoke_certificate (its body checks owner or admin)');

select ok(has_function_privilege('anon', 'public.verify_certificate(text)', 'EXECUTE'),
  'F-19: the public certificate check still works signed out');

-- Members keep what they need: the revoke touches anon and PUBLIC only.
select is(
  (select coalesce(array_agg(f order by f), '{}') from unnest(array[
     'public.join_space(text,text)', 'public.set_task_done(uuid,date,boolean,uuid,timestamptz)', 'public.book_leave(uuid,date)',
     'public.cancel_membership(uuid,bigint)', 'public.vote_pardon(uuid,boolean)']) f
    where to_regprocedure(f) is null or not has_function_privilege('authenticated', to_regprocedure(f), 'EXECUTE')),
  '{}'::text[],
  'F-19: members can still call their everyday SECURITY DEFINER functions');

select * from finish();
rollback;
