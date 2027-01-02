"""Every kind, on a local database the migrations have just made. No storage is called. CI runs it; by hand: LOCAL_DB=... """
import os
import uuid

import psycopg2

from kinds import KINDS, ON_ITS_DATE, UNLESS_STARRED, Kind
from production import Stopped, due, process

URL = os.environ.get('LOCAL_DB', 'postgresql://postgres:postgres@127.0.0.1:54322/postgres')
db = psycopg2.connect(URL)
if db.info.host not in ('127.0.0.1', 'localhost'):
    raise SystemExit('A local database only.')
cur = db.cursor()
person, group = str(uuid.uuid4()), str(uuid.uuid4())
PICTURES = ('donation_proof', 'post_image', 'journal_image', 'pause_photo')
with db:
    cur.execute('insert into auth.users (id, email) values (%s, %s)', (person, f'{person}@example.test'))
    cur.execute('insert into public.spaces (id, slug, name) values (%s, %s, %s)', (group, 'keep-' + group[:8], 'Sample group'))


def new(kind, days_past, *, starred=False, down=False):
    """One sample file of this kind, that many days past its date. down: its owner took it down."""
    with db:
        cur.execute("""insert into public.files (space_id, owner_id, kind, mime, size_bytes, duration_seconds, created_at)
                       values (%s, %s, %s, %s, 4, %s, now() - interval '91 days') returning id, r2_key""",
                    (group, person, kind, 'image/png' if kind in PICTURES else 'audio/webm', None if kind in PICTURES else 1))
        file_id, key = cur.fetchone()
        cur.execute("""update public.files set retention_until = now() - make_interval(days => %s), starred = %s,
                       removed_at = case when %s then now() end where id = %s""", (days_past, starred, down, file_id))
    return key


def left():
    with db:
        cur.execute('select r2_key from public.files where space_id = %s', (group,))
        return {row[0] for row in cur.fetchall()}


def counts(names=None):
    return {kind: n for kind, n, _ in due(db, names or list(KINDS))}


assert counts() == {}, 'Run this on a database with no files past their date.'

# 1. Every kind, in every state.
goes, stays = set(), set()
for kind, rule in KINDS.items():
    by_date = rule.goes in (ON_ITS_DATE, UNLESS_STARRED)
    (goes if by_date else stays).add(new(kind, 1))                                  # past its date, still in use
    (goes if rule.goes == ON_ITS_DATE else stays).add(new(kind, 1, starred=True))   # and starred
    goes.add(new(kind, 1, down=True))                                               # taken down
    goes.add(new(kind, 1, starred=True, down=True))                                 # taken down, the star left on
    stays.add(new(kind, -1))                                                        # not due yet
with db:  # A proof nobody has confirmed has no date.
    cur.execute("""insert into public.files (space_id, owner_id, kind, mime, size_bytes, created_at)
                   values (%s, %s, 'donation_proof', 'image/png', 4, now() - interval '91 days')
                   returning r2_key, retention_until""", (group, person))
    key, date = cur.fetchone()
    assert date is None
    stays.add(key)

before = counts()
assert sum(before.values()) == len(goes) and set(before) == set(KINDS), before
assert left() == goes | stays, 'Counting changed something.'

# 2. At most so many a run; then the rest; then nothing more.
removed, deleted = [], {}
assert process(db, list(KINDS), removed.append, 5, deleted=deleted) == 0
assert len(removed) == 5 == sum(deleted.values()) and set(removed) <= goes
assert process(db, list(KINDS), removed.append, deleted=deleted) == 0
assert sorted(removed) == sorted(goes) and deleted == before, 'Each object once, and only the ones that go.'
assert left() == stays
assert process(db, list(KINDS), removed.append) == 0 and len(removed) == len(goes)

# 3. Only the kinds it was given.
kept, shot = new('post_image', 2, down=True), new('pause_photo', 1)
free = {**KINDS, 'pause_photo': Kind(ON_ITS_DATE, needs_switch=False)}
removed.clear()
assert process(db, ['pause_photo'], removed.append, kinds=free) == 0
assert shot in removed and kept in left() and all('/pause_photo/' in key for key in removed)

# 4. Storage refuses: the row stays, and the next run finishes it.
def refuse(_key):
    raise Stopped('no')


try:
    process(db, list(KINDS), refuse)
    raise SystemExit('It went on after storage refused.')
except Stopped:
    assert kept in left()

# 5. Starred after the list was made, before its turn: kept.
first, second = new('reflection_note', 9), new('reflection_note', 8)
other = psycopg2.connect(URL)


def star_the_second(key):
    if key == first:
        with other, other.cursor() as c:
            c.execute('update public.files set starred = true where r2_key = %s', (second,))


process(db, list(KINDS), star_the_second)
assert first not in left() and second in left() and kept not in left()

# 6. A key that isn't the row's own: the object is never touched.
odd = new('post_image', 1, down=True)
with db:
    cur.execute('update public.files set r2_key = %s where r2_key = %s', ('not/its/own', odd))
removed.clear()
assert process(db, list(KINDS), removed.append) == 1 and not removed and 'not/its/own' in left()

# 7. A kind the database allows and nobody decided on.
fewer = {k: v for k, v in KINDS.items() if k != 'pause_photo'}
for call in (lambda: due(db, list(fewer), fewer), lambda: process(db, list(fewer), removed.append, kinds=fewer)):
    try:
        call()
        raise SystemExit('It went on with a kind nobody decided on.')
    except Stopped as reason:
        assert 'pause_photo' in str(reason)
assert not removed
print(f'{len(goes)} went and {len(stays)} stayed, each kind by its own rule; the limit, a late star, a refusal, a wrong key and an unknown kind all held.')
