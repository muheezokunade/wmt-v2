-- CARD-02: turns the new share cards on, on the runner's own database. LOCAL SUPABASE ONLY
-- (.github/workflows/e2e-local.yml): they stay off everywhere else.
\set ON_ERROR_STOP on
update public.platform_flags set enabled = true where key = 'more_share_cards';
select 'The new share cards are on, on this local database' as done;
