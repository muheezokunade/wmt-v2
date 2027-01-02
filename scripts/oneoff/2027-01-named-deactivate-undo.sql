-- Undo NAMED-DEACTIVATE (20270222997636): only the owner can deactivate again, and the names are removed. Nobody already deactivated
-- changes. The app carries on: without the function, the button shows for the owner only.
begin;
set local lock_timeout = '5s';
do $$
declare
  v_def text := pg_get_functiondef('public.deactivate_member(uuid,uuid,text)'::regprocedure);
  c_new constant text := 'if not public.can_deactivate_members(p_space) then raise exception ''not_allowed'' using errcode = ''42501''; end if; /* NAMED-DEACTIVATE */';
begin
  if (length(v_def) - length(replace(v_def, c_new, ''))) / length(c_new) <> 1 then raise exception 'NAMED-DEACTIVATE: deactivate_member has changed since'; end if;
  execute replace(v_def, c_new, 'perform private.require_owner(p_space); /* OWNER-ONLY */');
end $$;
drop function public.can_deactivate_members(uuid);
drop table private.deactivate_people;
do $$ begin
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    delete from supabase_migrations.schema_migrations where version = '20270222997636';
  end if;
end $$;
commit;
