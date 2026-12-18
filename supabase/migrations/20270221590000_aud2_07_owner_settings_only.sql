-- AUD2-07 (re-audit, 18 Dec): a Space's rules change only through save_owner_settings, behind its switch.
--
-- Until now an owner could update space_settings straight through the data API (the column grants from
-- spaces_core, built_in_salah, f20_quiet_hours, d21_slept_off and d05c_whatsapp, with the space_settings_update
-- policy), even while "owner settings" (MT-02) is switched off. Only the fee guard stopped a price above 0.
--
-- Now nobody signed in can update the table at all. Every owner change goes through public.save_owner_settings,
-- which checks the owner and the switch (private.assert_owner_settings) and is written down by space_settings_audit.
-- Nothing in the app writes space_settings directly (checked 18 Dec: only reads), so nothing else changes for members.
-- The settings that save_owner_settings doesn't take (time zone, quiet hours, built-in prayers, the other modules)
-- stay as they are; changing them is a job for Muheez in SQL, as it has been in practice.

-- Table-level revoke takes every column-level update grant with it.
revoke update on public.space_settings from authenticated, anon, public;
revoke insert, delete, truncate on public.space_settings from authenticated, anon, public;

-- The policy that let owners through is no longer reachable; drop it so it can't come back by accident.
drop policy if exists space_settings_update on public.space_settings;
