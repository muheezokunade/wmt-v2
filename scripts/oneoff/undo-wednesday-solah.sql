-- UNDO-WEDNESDAY, the Solah rule only (Reviewer, #830 28 Dec 16:36): 997560, 997550 and 997500 back; the coach (997000),
-- SAME-DATE (996500) and PAUSE-FEE (996000) stay. Only with Muheez, and only after the app has gone back
-- (docs/runbooks/undo-wednesday.sql, BEFORE THE FIRST LINE). Clean until 4pm Lagos on Friday 1 January; with
-- undo-wednesday-recount.sql until 2am Lagos on Saturday 2 January (the page's WHEN NOT TO USE IT).
-- This only names the way and runs the page. Counts and steps only in its output.
\set way solah
\ir ../../docs/runbooks/undo-wednesday.sql
