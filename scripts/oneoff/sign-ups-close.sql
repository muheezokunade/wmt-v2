-- JOIN-SWITCH: closes WMT 2027 sign-ups, if Admin → Sign-ups can't be used. Kept until launch (docs/runbooks/go-live.md).
-- On production it needs Muheez's explicit yes.
select private.put_season_open('2027', false, null) as sign_ups_open;
select public.season_open('2027') as the_join_page_says_open;
