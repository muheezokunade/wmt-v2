-- Throwaway: a table with RLS off, to prove the pgTAP guard fails CI. Never merged.
create table public.tmp_rls_off (id uuid primary key default gen_random_uuid(), space_id uuid not null);
