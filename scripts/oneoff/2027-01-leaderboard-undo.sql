-- LEADERBOARD undo (20270222997635), by itself. Staging first; production only with Muheez. Release the app without the page
-- first: until then it says the leaderboard couldn't be loaded, and everything else works. Run it before PRAYERS-APART's undo
-- (20270222997500), whose table it reads. Nothing of a member's is lost: who hides their name is on their profile, from before.
-- A second run refuses (the functions don't exist).
begin;
drop function public.leaderboard(uuid, text, text, date, integer);
drop function private.group_day(uuid, date);
drop function private.board_missed(public.day_results), private.board_order(text, uuid), private.board_letter(bigint),
  private.board_step(numeric), private.board_start();
drop table private.board_salt;
commit;
notify pgrst, 'reload schema';
