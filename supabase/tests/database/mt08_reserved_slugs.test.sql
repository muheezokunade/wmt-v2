-- MT-08: reserved Space names. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(9);
select throws_ok($$ insert into public.spaces (slug, name) values ('admin', 'Not us') $$, 'P0001', 'slug_reserved', 'MT-08: a new Space can''t be "admin"');
select throws_ok($$ insert into public.spaces (slug, name) values ('wmt-support', 'Not us') $$, 'P0001', 'slug_reserved', 'MT-08: nor look like our support');
select throws_ok($$ insert into public.spaces (slug, name) values ('xn--nor-8na', 'Lookalike') $$, 'P0001', 'slug_reserved', 'MT-08: nor use another alphabet''s lookalikes');
select lives_ok($$ insert into public.spaces (slug, name) values ('mt08-noor', 'Noor') $$, 'MT-08: an ordinary name is fine');
select throws_ok($$ update public.spaces set slug = 'login' where slug = 'mt08-noor' $$, 'P0001', 'slug_reserved', 'MT-08: nor can one change to a reserved name');
select lives_ok($$ update public.spaces set name = 'Noor two' where slug = 'mt08-noor' $$, 'MT-08: other changes aren''t checked');
select is((select count(*)::int from public.spaces where slug = any (private.reserved_space_slugs())), 0, 'MT-08: no Space has a reserved name now');
select ok(exists (select 1 from public.spaces where slug = 'wmt'), 'MT-08: WMT keeps its own');
select ok(not has_function_privilege('authenticated', 'private.reserved_space_slugs()', 'execute'), 'MT-08: the list isn''t callable by members');
select * from finish();
rollback;
