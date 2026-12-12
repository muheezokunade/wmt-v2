-- D-11 (Reviewer, #27, 12 Dec): a member moved from the old app gets a shorter welcome on first
-- sign-in: about me (name, Brother/Sister once, 18+), the covenant, then the family consent and
-- the family reveal. No focus, blockers or starter plan: their goals came with them.
--
-- The move marks them: when migration.run records a member (migration.id_map, old_table 'users'),
-- their WMT onboarding row is created, or marked, with from_old_app. No change to the move itself.
alter table public.onboarding add column from_old_app boolean not null default false;

create function migration.mark_old_app_member() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
begin
  if new.old_table = 'users' and v_space is not null
     and exists (select 1 from public.profiles where id = new.new_id) then
    insert into public.onboarding as o (space_id, user_id, step, from_old_app)
    values (v_space, new.new_id, 1, true)
    on conflict (space_id, user_id) do update set from_old_app = true;
  end if;
  return new;
end;
$$;
revoke execute on function migration.mark_old_app_member() from public, anon, authenticated;

create trigger id_map_mark_old_app_member
  after insert on migration.id_map
  for each row execute function migration.mark_old_app_member();
