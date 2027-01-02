-- NAMED-DEACTIVATE (Muheez, 2 January 2027): the group's owner can let an admin he names deactivate members. Until now only the owner
-- could (OWNER-ONLY). Nobody is named here: that's one row, added by script on his word.
-- * For ordinary members only: private.may_deactivate already keeps an admin from deactivating the owner, another admin or themselves.
-- * Bringing someone back, and the reason they're away, stay the owner's.
-- * It holds only while the person is an active admin of the group. Every deactivation is in the audit log with who did it, as before.
-- Undo: scripts/oneoff/2027-01-named-deactivate-undo.sql.
create table private.deactivate_people (
  space_id uuid not null references public.spaces(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  given_at timestamptz not null default now(),
  primary key (space_id, user_id)
);
create index deactivate_people_user on private.deactivate_people (user_id);
alter table private.deactivate_people enable row level security;
revoke all on private.deactivate_people from public, anon, authenticated;

-- The owner, or an admin the owner named. Also read by the members page, for the button.
create function public.can_deactivate_members(p_space uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_role(p_space, '{owner}')
      or (private.has_role(p_space, '{admin}')
          and exists (select 1 from private.deactivate_people d where d.space_id = p_space and d.user_id = private.current_user_id()))
$$;
revoke all on function public.can_deactivate_members(uuid) from public, anon;
grant execute on function public.can_deactivate_members(uuid) to authenticated;

do $$
declare
  v_def text := pg_get_functiondef('public.deactivate_member(uuid,uuid,text)'::regprocedure);
  c_old constant text := 'perform private.require_owner(p_space); /* OWNER-ONLY */';
begin
  if (length(v_def) - length(replace(v_def, c_old, ''))) / length(c_old) <> 1 then raise exception 'NAMED-DEACTIVATE: deactivate_member has changed'; end if;
  execute replace(v_def, c_old, 'if not public.can_deactivate_members(p_space) then raise exception ''not_allowed'' using errcode = ''42501''; end if; /* NAMED-DEACTIVATE */');
end $$;
