-- Undo MY-PROGRESS (20270223006000) by itself: the report's numbers function and its two helpers go. Nothing else changes:
-- it stores nothing, so there is nothing to delete. Turn the screen off first (VITE_MY_PROGRESS), so nothing asks for it.
begin;
drop function public.my_progress(uuid, date);
drop function private.my_day_acts(uuid, uuid, date, text);
drop function private.my_series_month(uuid, uuid, uuid, date);
commit;
