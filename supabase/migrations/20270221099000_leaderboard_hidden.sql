-- G-02 slice 2: a member hides their own name on individual leaderboards (C12; the column came in
-- 20270203091000_seasons.sql, but members had no way to set it). Only their own row (profiles RLS).
grant update (leaderboard_hidden) on public.profiles to authenticated;
