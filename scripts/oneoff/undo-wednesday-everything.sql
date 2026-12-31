-- UNDO-WEDNESDAY, everything (Reviewer, #830 28 Dec 16:36): the six updates of Wednesday 30 December back, newest first.
-- Only with Muheez, and only after the app has gone back (docs/runbooks/undo-wednesday.sql, BEFORE THE FIRST LINE).
-- This only names the way and runs the page, which calls each update's own undo. Counts and steps only in its output.
-- After it: undo-wednesday-count.sql, then, with Muheez, undo-wednesday-recount.sql.
\set way everything
\ir ../../docs/runbooks/undo-wednesday.sql
