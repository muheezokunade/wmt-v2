#!/usr/bin/env bash
# OLD-ACCOUNTS-CLOSE (#27, 22 Dec): proves close-old-list.sql and close-old-accounts.sql on throwaway databases, made-up
# accounts only. One database stands in for v2 production (the move's map, as in 20270113090000_migration_run.sql), the
# other for the old app (its public.users, as its 20260403 migrations make it, with is_active and the updated_at trigger).
# Needs PostgreSQL 16's binaries (initdb, pg_ctl, psql). Touches no real database.
set -euo pipefail
cd "$(dirname "$0")/../.."
BIN=${PG_BIN:-/usr/lib/postgresql/16/bin}
WORK=$(mktemp -d); PORT=${PG_PORT:-55447}
run() { if [ "$(id -u)" = 0 ]; then chown -R nobody "$WORK"; su -s /bin/bash nobody -c "$*"; else eval "$*"; fi; }
run "$BIN/initdb -D $WORK/data -U postgres -A trust >/dev/null && $BIN/pg_ctl -D $WORK/data -o \"-p $PORT -k $WORK -c listen_addresses=''\" -l $WORK/log start >/dev/null"
trap 'run "$BIN/pg_ctl -D $WORK/data stop -m fast >/dev/null"; rm -rf "$WORK"' EXIT
q() { psql -X -q -At -h "$WORK" -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -d "$1" "${@:2}"; }
fail=0
ok() { if [ "$2" = "$3" ]; then echo "ok - $1"; else echo "not ok - $1 (got '$2', want '$3')"; fail=1; fi; }
q postgres -c "create database v2" -c "create database old"

# v2: the move's map and the old app's export, exactly as the migration creates them.
q v2 -c "create schema migration; create schema auth; create table auth.users (id uuid primary key, email text not null);"
awk '/^create table migration.id_map \(/,/^\);/' supabase/migrations/20270113090000_migration_run.sql | q v2
grep '^create table migration.old_users ' supabase/migrations/20270113090000_migration_run.sql | q v2

# The old app: its members table, with the column and trigger the deactivation relies on.
q old <<'SQL'
create function public.set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = timezone('utc', now()); return new; end $$;
create table public.users (
  id uuid primary key, username text not null, email text not null, is_admin boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()), updated_at timestamptz not null default timezone('utc', now()));
create trigger users_set_updated_at before update on public.users for each row execute function public.set_updated_at();
SQL

# Made-up accounts. a, b, c: moved on the night, active members. d: an admin moved on the night. e: a beta member moved on
# 20 December, still active in the old app. f: never moved. g: moved on the night, already closed in the old app.
# h: moved the next morning, after the window. i: moved on the night, with is_active and is_admin empty (the old app's
# columns don't allow it today): both parts count it as an open member's account.
q old -c "alter table public.users alter is_active drop not null, alter is_admin drop not null"
declare -A id moved active admin
for k in a b c d e f g h i; do id[$k]=$(q postgres -c "select gen_random_uuid()"); done
moved=([a]='2026-12-29 22:20+00' [b]='2026-12-29 22:21+00' [c]='2026-12-29 23:59+00' [d]='2026-12-29 22:20+00'
       [e]='2026-12-20 09:00+00' [g]='2026-12-29 22:22+00' [h]='2026-12-30 08:00+00' [i]='2026-12-29 22:23+00')
active=([a]=t [b]=t [c]=t [d]=t [e]=t [f]=t [g]=f [h]=t [i]=)
admin=([a]=f [b]=f [c]=f [d]=t [e]=f [f]=f [g]=f [h]=f [i]=)
for k in a b c d e f g h i; do
  q old -c "insert into public.users (id, username, email, is_admin, is_active, updated_at) values ('${id[$k]}', 'member_$k', '$k@example.test', nullif('${admin[$k]}', '')::boolean, nullif('${active[$k]}', '')::boolean, '2026-12-01')"
  q v2 -c "insert into migration.old_users values ('${id[$k]}', '$k@example.test', nullif('${active[$k]}', '')::boolean, nullif('${admin[$k]}', '')::boolean, '2026-03-01')"
  if [ -n "${moved[$k]:-}" ]; then
    new=$(q postgres -c "select gen_random_uuid()")
    q v2 -c "insert into auth.users values ('$new', '$k@example.test')" \
         -c "insert into migration.id_map (old_table, old_id, new_id, moved_at) values ('users', '${id[$k]}', '$new', '${moved[$k]}')"
  fi
done
# A re-run of the move that night keeps each member's first moved_at (the map's "on conflict"), so e stays on the 20th.
q v2 -c "insert into migration.id_map (old_table, old_id, new_id) values ('users', '${id[e]}', gen_random_uuid())
         on conflict (old_table, old_id) do update set new_id = migration.id_map.new_id"

# Part 1 on "v2", part 2 on "the old app", as Muheez would: copy the cell across.
listed=$(q v2 -F '|' -f scripts/migration/close-old-list.sql)
members=${listed%%|*}; ids=${listed#*|}
want=$(printf '%s\n' "${id[a]}" "${id[b]}" "${id[c]}" "${id[i]}" | sort | paste -sd, -)
ok "part 1 lists only the night's active members: a, b, c and i" "$members $ids" "4 {$want}"
close() { sed "s/PASTE_OLD_IDS_HERE/$1/" scripts/migration/close-old-accounts.sql | q old; }
ok "part 2 closes as many as part 1 listed" "$(close "$ids")" "4"
state=$(q old -c "select string_agg(right(username, 1) || '=' || is_active, ' ' order by username) from public.users")
ok "only a, b, c and i are closed; the admin, the beta member, the unmoved, the late and the already-closed are as they were" \
  "$state" "a=false b=false c=false d=true e=true f=true g=false h=true i=false"
ok "a closed account's updated_at is set by the old app's own trigger" \
  "$(q old -c "select bool_and(updated_at > '2026-12-02') from public.users where not is_active and username <> 'member_g'")" "t"
ok "running part 2 again closes nothing more" "$(close "$ids")" "0"
ok "an empty list closes nothing" "$(close "{}")" "0"

# Undo for one member: find the old id from the email in v2, then reopen that one account in the old app.
undo_id=$(q v2 -c "$(awk '/^-- undo-lookup$/{f=1; next} f&&/^```/{exit} f' docs/runbooks/migration-switch.md | sed "s/THEIR_EMAIL/b@example.test/")")
ok "the undo lookup finds the member's old id from her email" "$undo_id" "${id[b]}"
ok "reopening one member is one line" \
  "$(q old -c "update public.users set is_active = true where id = '$undo_id' returning is_active")" "t"
ok "and touches nobody else" \
  "$(q old -c "select string_agg(right(username, 1) || '=' || is_active, ' ' order by username) from public.users")" \
  "a=false b=true c=false d=true e=true f=true g=false h=true i=false"
exit $fail
