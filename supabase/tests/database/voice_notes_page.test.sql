-- Community > Voice notes (Muheez's B, 16 Dec, #27). Own rows only; rolls back.
-- Space A: e0 owner, e1 and e2 members, e5 has left, e6 admin. Space B: e4.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(35);

insert into auth.users (id, email)
select ('d7b00000-0000-4000-8000-0000000000' || x)::uuid, 'd7b-' || x || '@example.test' from unnest(array['e0','e1','e2','e4','e5','e6']) x;
update public.profiles set first_name = case right(id::text, 2) when 'e1' then 'Aisha' when 'e2' then 'Maryam' else 'Other' end where id::text like 'd7b00000-%';
insert into public.spaces (id, slug, name) values ('d7b00000-0000-4000-8000-0000000000a1', 'd7b-a', 'Voices A'), ('d7b00000-0000-4000-8000-0000000000a2', 'd7b-b', 'Voices B');
insert into public.memberships (space_id, user_id, role, status) values
  ('d7b00000-0000-4000-8000-0000000000a1', 'd7b00000-0000-4000-8000-0000000000e0', 'owner', 'active'),
  ('d7b00000-0000-4000-8000-0000000000a1', 'd7b00000-0000-4000-8000-0000000000e1', 'member', 'active'),
  ('d7b00000-0000-4000-8000-0000000000a1', 'd7b00000-0000-4000-8000-0000000000e2', 'member', 'active'),
  ('d7b00000-0000-4000-8000-0000000000a1', 'd7b00000-0000-4000-8000-0000000000e5', 'member', 'removed'),
  ('d7b00000-0000-4000-8000-0000000000a1', 'd7b00000-0000-4000-8000-0000000000e6', 'admin', 'active'),
  ('d7b00000-0000-4000-8000-0000000000a2', 'd7b00000-0000-4000-8000-0000000000e4', 'member', 'active');
insert into public.space_settings (space_id, module_community) values
  ('d7b00000-0000-4000-8000-0000000000a1', true), ('d7b00000-0000-4000-8000-0000000000a2', true)
  on conflict (space_id) do update set module_community = true;

-- f1 Aisha's reflection; f2 Maryam's buddy note for Aisha; f3 an older private one; f4 uploaded but never
-- sent; f5 by someone who left; f6 in Space B.
insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds, visibility, created_at)
select ('d7b00000-0000-4000-8000-0000000000f' || n)::uuid, ('d7b00000-0000-4000-8000-0000000000' || sp)::uuid, ('d7b00000-0000-4000-8000-0000000000' || o)::uuid,
       k, 'audio/webm', 1000, d, v, now() - make_interval(hours => n)
  from (values (1, 'a1', 'e1', 'reflection_note', 300, 'space'), (2, 'a1', 'e2', 'buddy_note', 120, 'space'), (3, 'a1', 'e1', 'reflection_note', 300, 'private'),
               (4, 'a1', 'e1', 'reflection_note', 300, 'space'), (5, 'a1', 'e5', 'reflection_note', 300, 'space'), (6, 'a2', 'e4', 'reflection_note', 300, 'space')) t(n, sp, o, k, d, v);
insert into public.miss_items (id, space_id, owner_id, member_id, day, kind, due_at, min_seconds, status, submitted_at, file_id)
select ('d7b00000-0000-4000-8000-0000000001f' || n)::uuid, ('d7b00000-0000-4000-8000-0000000000' || sp)::uuid, ('d7b00000-0000-4000-8000-0000000000' || o)::uuid,
       ('d7b00000-0000-4000-8000-0000000000' || m)::uuid, current_date - n, k::public.miss_item_kind, now(), 120, 'submitted', now(), ('d7b00000-0000-4000-8000-0000000000f' || n)::uuid
  from (values (1, 'a1', 'e1', 'e1', 'reflection_note'), (2, 'a1', 'e2', 'e1', 'buddy_note'), (3, 'a1', 'e1', 'e1', 'reflection_note'),
               (5, 'a1', 'e5', 'e5', 'reflection_note'), (6, 'a2', 'e4', 'e4', 'reflection_note')) t(n, sp, o, m, k);

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'd7b00000-0000-4000-8000-0000000000' || p_user, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.page() returns jsonb language sql as $$ select public.space_voice_notes('d7b00000-0000-4000-8000-0000000000a1') $$;
create function pg_temp.listed() returns text language sql as $$
  select coalesce(string_agg((x ->> 'name') || ' ' || (x ->> 'kind') || ' ' || (x ->> 'seconds') || coalesce(' for ' || (x ->> 'for_name'), '') || case when (x ->> 'mine')::boolean then ' (mine)' else '' end, ', ' order by n), 'nothing')
    from jsonb_array_elements(pg_temp.page() -> 'notes') with ordinality t(x, n) $$;
create function pg_temp.playable(p_n text) returns boolean language sql as $$ select exists (select 1 from public.files where id = ('d7b00000-0000-4000-8000-0000000000f' || p_n)::uuid) $$;
create function pg_temp.del(p_n text) returns void language sql as $$ select public.delete_voice_note(('d7b00000-0000-4000-8000-0000000000f' || p_n)::uuid) $$;

-- What's on the page.
select pg_temp.act_as('e2');
select is(pg_temp.listed(), 'Aisha reflection_note 300, Maryam buddy_note 120 for Aisha (mine)', 'newest first, with names, kind, length and who a buddy note was for');
select ok(not (pg_temp.page() -> 'notes')::text like '%f3"%', 'an older, private note isn''t listed');
select ok(not (pg_temp.page() -> 'notes')::text like '%f4"%', 'nor one recorded but never sent');
select ok(not (pg_temp.page() -> 'notes')::text like '%f5"%', 'nor one by someone who left');
select ok(not (pg_temp.page() -> 'notes')::text like '%f6"%', 'nor one from another Space');
select is(pg_temp.page() ->> 'can_remove', 'false', 'a member isn''t offered Remove');
select pg_temp.act_as('e4');
select throws_ok('select pg_temp.page()', '42501', 'community_unavailable', 'a member of another Space can''t open the page');
select pg_temp.act_as('e5');
select throws_ok('select pg_temp.page()', '42501', 'community_unavailable', 'nor can someone who left');
reset role;
select ok(not has_function_privilege('anon', 'public.space_voice_notes(uuid,timestamptz,uuid)', 'execute')
      and not has_function_privilege('anon', 'public.delete_voice_note(uuid)', 'execute'), 'nor anyone signed out');
update public.space_settings set module_community = false where space_id = 'd7b00000-0000-4000-8000-0000000000a1';
select pg_temp.act_as('e2');
select throws_ok('select pg_temp.page()', '42501', 'community_unavailable', 'nor a Space with Community switched off');
reset role;
update public.space_settings set module_community = true where space_id = 'd7b00000-0000-4000-8000-0000000000a1';

-- Who can't delete.
select pg_temp.act_as('e2');
select throws_ok($$ select pg_temp.del('1') $$, '42501', 'not_allowed', 'a member can''t delete someone else''s note');
select throws_ok($$ select pg_temp.del('6') $$, '42501', 'not_allowed', 'nor one in another Space');
select throws_ok($$ update public.files set removed_at = now() $$, '42501', null, 'nor hide one directly');
select pg_temp.act_as('e6');
select throws_ok($$ select pg_temp.del('6') $$, '42501', 'not_allowed', 'an admin can''t remove one from another Space');
select throws_ok($$ select pg_temp.del('3') $$, '42501', 'not_allowed', 'nor an older, private one');

-- A member deletes her own.
select pg_temp.act_as('e1');
update public.files set starred = true where id = 'd7b00000-0000-4000-8000-0000000000f1';
select lives_ok($$ select pg_temp.del('1') $$, 'a member deletes her own note');
select ok(not pg_temp.playable('1'), 'she can''t play it any more');
select pg_temp.act_as('e2');
select ok(not pg_temp.playable('1'), 'nor can another member');
select is(pg_temp.listed(), 'Maryam buddy_note 120 for Aisha (mine)', 'and it''s off the page');
select pg_temp.act_as('e0');
select ok(not pg_temp.playable('1'), 'nor can the owner');
reset role;
select is((select status::text || ' ' || (file_id is null) from public.miss_items where id = 'd7b00000-0000-4000-8000-0000000001f1'), 'submitted true', 'what she sent for her missed day still counts');
select ok('d7b00000-0000-4000-8000-0000000000f1' in (select id from private.files_due_for_deletion(5000)), 'the nightly retention deletes the recording, starred or not');
select is((select action || ' ' || (details ->> 'owner_id' = actor_id::text) from public.audit_log where target_id = 'd7b00000-0000-4000-8000-0000000000f1'), 'voice_note.deleted true', 'it''s in the audit log as hers');

-- Her deleted note can't clear another missed day (one file clears one item, D-05).
insert into public.miss_items (id, space_id, owner_id, member_id, day, kind, due_at, min_seconds, status) values
  ('d7b00000-0000-4000-8000-0000000001f7', 'd7b00000-0000-4000-8000-0000000000a1', 'd7b00000-0000-4000-8000-0000000000e1', 'd7b00000-0000-4000-8000-0000000000e1', current_date - 7, 'reflection_note', now() + interval '1 day', 120, 'open');
select pg_temp.act_as('e1');
select throws_ok($$ select public.submit_miss_item('d7b00000-0000-4000-8000-0000000001f7', 'd7b00000-0000-4000-8000-0000000000f1') $$, 'P0001', 'wrong_file', 'a deleted note can''t clear another missed day');
select lives_ok($$ select public.submit_miss_item('d7b00000-0000-4000-8000-0000000001f7', 'd7b00000-0000-4000-8000-0000000000f4') $$, 'a new recording still does');
reset role;
update public.miss_items set status = 'open', file_id = null, submitted_at = null where id = 'd7b00000-0000-4000-8000-0000000001f7';

-- A buddy note stays when the person it was for leaves, without her name.
update public.memberships set status = 'removed' where user_id = 'd7b00000-0000-4000-8000-0000000000e1';
select pg_temp.act_as('e2');
select is(pg_temp.listed(), 'Maryam buddy_note 120 (mine)', 'a buddy note no longer names someone who has left');
reset role;
update public.memberships set status = 'active' where user_id = 'd7b00000-0000-4000-8000-0000000000e1';
select pg_temp.act_as('e2');
select is(pg_temp.listed(), 'Maryam buddy_note 120 for Aisha (mine)', 'and does again if she comes back');

-- An admin removes someone's.
select pg_temp.act_as('e6');
select is(pg_temp.page() ->> 'can_remove', 'true', 'an admin is offered Remove');
select lives_ok($$ select pg_temp.del('2') $$, 'and can remove a note');
select lives_ok($$ select pg_temp.del('2') $$, 'twice is harmless');
select pg_temp.act_as('e2');
select ok(not pg_temp.playable('2'), 'its author can''t play it either');
reset role;
select is((select string_agg(action || ' ' || right(actor_id::text, 2), ',') from public.audit_log where target_id = 'd7b00000-0000-4000-8000-0000000000f2'), 'voice_note.removed e6', 'the audit log says who removed it, once');

-- Pages of 20, with no gap and no repeat when several share a moment.
insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds, visibility, created_at)
select ('d7b00000-0000-4000-8000-0000000002' || lpad(n::text, 2, '0'))::uuid, 'd7b00000-0000-4000-8000-0000000000a1', 'd7b00000-0000-4000-8000-0000000000e1', 'reflection_note', 'audio/webm', 1000, 300, 'space',
       now() - make_interval(hours => n / 10) from generate_series(1, 45) n;
insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds, status, submitted_at, file_id)
select 'd7b00000-0000-4000-8000-0000000000a1', 'd7b00000-0000-4000-8000-0000000000e1', 'd7b00000-0000-4000-8000-0000000000e1', current_date - 100 - n, 'reflection_note', now(), 300, 'confirmed', now(),
       ('d7b00000-0000-4000-8000-0000000002' || lpad(n::text, 2, '0'))::uuid from generate_series(1, 45) n;
create function pg_temp.walk() returns text language plpgsql as $$
declare v jsonb; seen uuid[] := '{}'; sizes text := ''; at timestamptz; last uuid;
begin
  loop
    v := public.space_voice_notes('d7b00000-0000-4000-8000-0000000000a1', at, last);
    sizes := sizes || jsonb_array_length(v -> 'notes') || ' ';
    select seen || array_agg((x ->> 'id')::uuid order by n), (array_agg((x ->> 'recorded_at')::timestamptz order by n desc))[1], (array_agg((x ->> 'id')::uuid order by n desc))[1]
      into seen, at, last from jsonb_array_elements(v -> 'notes') with ordinality t(x, n);
    exit when not (v ->> 'more')::boolean or length(sizes) > 40;
  end loop;
  return sizes || 'different ' || (select count(distinct u) from unnest(seen) u);
end $$;
select pg_temp.act_as('e2');
select is(pg_temp.walk(), '20 20 5 different 45', '45 notes come as 20, 20 and 5, each once');
reset role;
update public.files set retention_until = now() - interval '1 minute' where id = 'd7b00000-0000-4000-8000-000000000201';
select pg_temp.act_as('e2');
select is(pg_temp.walk(), '20 20 4 different 44', 'one past its 90 days is gone before the nightly job runs');
reset role;
select is((select count(*)::int from pg_policies where tablename = 'files' and policyname = 'files_not_removed' and permissive = 'RESTRICTIVE'), 1, 'the rule that hides a deleted note applies on top of every other');

select * from finish();
rollback;
