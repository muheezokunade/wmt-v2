#!/usr/bin/env bash
# check-moved.sh and moved-already.sql: a family that has already moved is refused unless "again" is ticked.
#   bash scripts/migration/check-moved.test.sh                   the refusals only
#   TEST_DB_URL=… bash scripts/migration/check-moved.test.sh     and the count, on made-up members, rolled back
set -euo pipefail
cd "$(dirname "$0")"
ok() { bash check-moved.sh "$@" >/dev/null || { echo "Should pass: $*"; exit 1; }; }
no() { if bash check-moved.sh "$@" >/dev/null; then echo "Should be refused: $*"; exit 1; fi; }
ok '0|10' false    # a family's first move
no '10|10' false   # moved already
no '1|10' false    # one of them has
no '1|10' ''       # the box missing is the same as not ticked
ok '4|10' true     # a run that stopped halfway, finished on purpose
no '' true         # not counted: never a guess
no '10' true
if [ -n "${TEST_DB_URL:-}" ]; then
  sql() { cat <<SQL
begin;
truncate migration.old_users, migration.old_families, migration.old_family_members;
insert into migration.old_users (id, email, is_active, is_admin, created_at)
select ('c1000000-0000-4000-8000-00000000000' || n)::uuid, 'moved-' || n || '@example.test', true, false, '2026-03-01' from generate_series(1, 5) n;
insert into migration.old_families (id, name) values
  ('c1f00000-0000-4000-8000-000000000001', 'Family One'), ('c1f00000-0000-4000-8000-000000000002', 'Family Two');
insert into migration.old_family_members (user_id, family_id)
select ('c1000000-0000-4000-8000-00000000000' || n)::uuid, ('c1f00000-0000-4000-8000-00000000000' || case when n <= 3 then 1 else 2 end)::uuid
  from generate_series(1, 5) n;
insert into migration.id_map (old_table, old_id, new_id, moved_at) values
  ('users', 'c1000000-0000-4000-8000-000000000001', gen_random_uuid(), '2026-12-23 22:30+00'),
  ('users', 'c1000000-0000-4000-8000-000000000002', gen_random_uuid(), '2026-12-24 22:50+00');
\i moved-already.sql
rollback;
SQL
  }
  count() { sql | psql "$TEST_DB_URL" -X -qAt -v ON_ERROR_STOP=1 -v families="$1" -v moved_before="${2:-}"; }
  is() { [ "$2" = "$3" ] || { echo "$1: got '$2', want '$3'"; exit 1; }; }
  is 'two of three moved' "$(count One)" '2|3'
  is 'none moved' "$(count 'two')" '0|2'
  is 'both families' "$(count 'One, Two')" '2|5'
  is 'one came over the day before: not in this run' "$(count One 2026-12-24)" '1|2'
  is 'and both when the date is later' "$(count One 2026-12-25)" '0|1'
  if count Three >/dev/null 2>&1; then echo 'An unknown family should stop the run'; exit 1; fi
fi
echo 'Families already moved: passed'
