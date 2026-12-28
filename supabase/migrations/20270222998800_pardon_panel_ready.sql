-- PARDON-NO-PANEL (Reviewer, #830 27 Dec c663). You → Grace offered "Stand in for 10 coins" in a Space with no pardon
-- panel, and the tap was refused ("panel_too_small": request_pardon wants three who can vote). The app now asks first,
-- and learns only whether there are enough, never who is on the panel or how many.
--
-- public.pardon_panel_ready(p_space): true when at least three can vote (active on the panel and active in the Space,
-- request_pardon's own rule), false when not, null for anyone who isn't a member. Undo: drop the function.
create function public.pardon_panel_ready(p_space uuid)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select case when private.is_member(p_space) then
    (select count(*) from public.pardon_reviewers pr
      where pr.space_id = p_space and pr.active and private.on_pardon_panel(pr.space_id, pr.user_id)) >= 3
  end
$$;
revoke all on function public.pardon_panel_ready(uuid) from public, anon;
grant execute on function public.pardon_panel_ready(uuid) to authenticated;
