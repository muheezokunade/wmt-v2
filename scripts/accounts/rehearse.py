"""The production path against a fresh local database, with storage faked. Runs on every pull request that touches it."""
import os
import sys

import psycopg2
from production import process

db = psycopg2.connect(os.environ.get('REHEARSE_DB', 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'))
cur = db.cursor()
SPACE, FAMILY = '0acd0000-0000-4000-8000-0000000000b1', '0acd0000-0000-4000-8000-0000000000c1'
people = {name: f'0acd0000-0000-4000-8000-0000000000a{i}' for i, name in
          enumerate(('owner', 'writer', 'speaker', 'broken', 'quiet', 'stays'))}


def one(query, args=()):
    with db:
        cur.execute(query, args)
        return cur.fetchone()[0]


with db:
    for name, user in people.items():
        cur.execute('insert into auth.users (id, email, email_confirmed_at) values (%s, %s, now())', (user, name + '@example.test'))
    cur.execute("insert into public.spaces (id, slug, name) values (%s, 'accounts-rehearsal', 'Rehearsal')", (SPACE,))
    for name, user in people.items():
        cur.execute('insert into public.memberships (space_id, user_id, role) values (%s, %s, %s)',
                    (SPACE, user, 'owner' if name == 'owner' else 'member'))
    for name in ('writer', 'stays'):
        cur.execute("""insert into public.website_registrations (space_id, season, first_name, email, whatsapp, focus)
                       values (%s, '2027', 'Sample', %s, '+2348000000001', array['Study'])""", (SPACE, name + '@example.test'))
    cur.execute("insert into public.buddy_families (id, space_id, name) values (%s, %s, 'Family')", (FAMILY, SPACE))
    cur.execute("insert into public.family_posts (space_id, family_id, author_id, kind, body) values (%s, %s, %s, 'text', 'Salaam')",
                (SPACE, FAMILY, people['writer']))
    for name in ('speaker', 'broken', 'stays'):
        cur.execute("""insert into public.files (space_id, owner_id, kind, mime, size_bytes, duration_seconds)
                       values (%s, %s, 'buddy_note', 'audio/webm', 4, 1) returning id""", (SPACE, people[name]))
        cur.execute("""insert into public.family_posts (space_id, family_id, author_id, kind, body, voice_file_id)
                       values (%s, %s, %s, 'text', '', %s)""", (SPACE, FAMILY, people[name], cur.fetchone()[0]))
    cur.execute('select r2_key from public.files where owner_id = %s', (people['broken'],))
    refused = cur.fetchone()[0]
    # The broken one asked first, so everyone else is behind them.
    for minutes, name in enumerate(('quiet', 'speaker', 'writer', 'owner', 'broken')):
        cur.execute("update public.profiles set deletion_requested_at = now() - make_interval(mins => %s) where id = %s",
                    (minutes, people[name]))

removed = []


def storage(key):
    if key == refused and storage.down:
        raise RuntimeError('Storage refused')
    removed.append(key)


storage.down = True
counts = lambda r: (r['waiting'], r['deleted'], r['held'], r['failed'])
alive = "select count(*) from auth.users where email like '%%@example.test' and id = any (%s::uuid[])"
everyone = list(people.values())

assert counts(process(db, False, storage, 20)) == (5, 0, 0, 0) and not removed, 'switched off, it only counts'
assert counts(process(db, True, storage, 4)) == (5, 0, 0, 5) and not removed, 'too many waiting: nobody is deleted'
assert one(alive, (everyone,)) == 6
first = process(db, True, storage, 20)
assert counts(first) == (5, 3, 1, 1), first
assert first['reasons'] == ['RuntimeError'], first
assert one(alive, (everyone,)) == 3, 'the owner, the one whose file is stuck, and the member who never asked'
assert len(removed) == 1
assert one('select array_agg(email) from public.website_registrations where space_id = %s', (SPACE,)) == ['stays@example.test'], \
    'a 2027 sign-up goes with its account, and nobody else\'s does'
storage.down = False
assert counts(process(db, True, storage, 20)) == (2, 1, 1, 0), 'the next night finishes it'
assert one(alive, (everyone,)) == 2
assert one('select count(*) from public.files where owner_id = %s', (people['stays'],)) == 1
assert one('select count(*) from public.family_posts where author_id = %s', (people['stays'],)) == 1
assert one("select count(*) from public.audit_log where action = 'account.deleted' and target_id = any (%s::uuid[])", (everyone,)) == 4
db.close()
print('Rehearsed: off only counts, too many stops, one stuck account waits while the rest go, an only owner is held.')
sys.exit(0)
