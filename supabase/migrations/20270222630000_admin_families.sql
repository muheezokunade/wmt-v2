-- ADMIN-FAMILIES (#27): the admin's family list took about a second with 1,280 people in families, because the privacy
-- rules on families, their members and their pairs ran two checks for every row. Who may read what doesn't change.
--
-- The two checks stay where they are (private.is_family_member and private.has_role). These two lists ask them once for
-- each of the reader's own families and Spaces, and the rules then look each row up in the lists.

-- Who is reading is asked once here too, not once for every row it passes (as 20270222550000 did for shares_family).
do $$
declare
  v_def text := pg_get_functiondef('private.is_family_member(uuid)'::regprocedure);
  v_old constant text := 'm.user_id = private.current_user_id()';
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'is_family_member is not as expected: read it before changing it';
  end if;
  execute replace(v_def, v_old, 'm.user_id = (select private.current_user_id())');
end $$;

create function private.reader_families() returns setof uuid
language sql stable security definer set search_path = '' rows 5 as $$
  select m.family_id from public.buddy_family_members m
   where m.user_id = (select private.current_user_id()) and private.is_family_member(m.family_id)
$$;

create function private.reader_admin_spaces() returns setof uuid
language sql stable security definer set search_path = '' rows 5 as $$
  select m.space_id from public.memberships m
   where m.user_id = (select private.current_user_id()) and private.has_role(m.space_id, '{owner,admin}')
$$;

revoke all on function private.reader_families(), private.reader_admin_spaces() from public, anon;
grant execute on function private.reader_families(), private.reader_admin_spaces() to authenticated;

-- Run while people use the app (#830, 24 Dec): the three tables are taken together, and never waited for long while holding
-- one. A request holds one family table and then wants the next, and each would wait for the other until the database cancels one.
do $$
declare
  v_before text := current_setting('lock_timeout');
  v_until timestamptz := clock_timestamp() + interval '60 seconds';  -- then it stops, nothing done, and the release tries again later
begin
  loop
    begin
      perform set_config('lock_timeout', '2s', true);     -- nothing is held yet; but everyone who asks after this waits behind it
      lock table public.buddy_families in access exclusive mode;
      lock table public.buddy_family_members in access exclusive mode nowait;  -- at once, or let go: someone may hold it and be waiting for us
      lock table public.buddy_pairs in access exclusive mode nowait;
      exit;
    exception when lock_not_available then             -- lets go of them all; those waiting go first
      if clock_timestamp() > v_until then raise exception 'ADMIN-FAMILIES: the family tables stayed in use too long; run this update again'; end if;
      perform pg_sleep(0.1);
    end;
  end loop;
  perform set_config('lock_timeout', v_before, true);
end $$;

do $$
declare t record; v_now text;
begin
  for t in select * from (values ('buddy_families', 'id'), ('buddy_family_members', 'family_id'), ('buddy_pairs', 'family_id')) x(tab, col) loop
    select pg_get_expr(polqual, polrelid) into v_now from pg_policy
     where polrelid = ('public.' || t.tab)::regclass and polname = t.tab || '_select';
    if v_now is distinct from format('(private.is_family_member(%s) OR private.has_role(space_id, ''{owner,admin}''::space_role[]))', t.col)
       and v_now is distinct from format('(private.is_family_member(%s) OR private.has_role(space_id, ''{owner,admin}''::public.space_role[]))', t.col) then
      raise exception 'The rule on % is not as expected: %', t.tab, v_now;
    end if;
    execute format('alter policy %I on public.%I using (%I in (select private.reader_families()) or space_id in (select private.reader_admin_spaces()))',
                   t.tab || '_select', t.tab, t.col);
  end loop;
end $$;
