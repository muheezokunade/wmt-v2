-- COACH-BUTTON-OFF (Muheez, 28 Dec): a member turns the coach's round button off for themselves (You > Settings).
-- Kept with the account, so it's the same on every phone and computer they use. Like leaderboard_hidden: only their own row
-- (profiles RLS), and Download my data has it by itself. Nothing about their chats or their agreement changes with it.
-- Undo: scripts/oneoff/2027-01-02-coach-button-undo.sql.
alter table public.profiles add column coach_button_hidden boolean not null default false;
comment on column public.profiles.coach_button_hidden is 'COACH-BUTTON-OFF: they turned the coach''s round button off. The coach still opens from Goals.';
grant update (coach_button_hidden) on public.profiles to authenticated;
