-- Undo MEMORISE-PLACES and drop the places members have set. Only after Muheez agreed: the runner takes no -v, so
-- this file is the -v drop_places=1 of 2027-01-memorise-places-undo.sql.
\set drop_places 1
\ir 2027-01-memorise-places-undo.sql
