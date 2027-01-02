"""Deletes files past their date: the object in storage first, then its row. Staging and production run this same code.

What goes, and when, is in kinds.py. The log is public: it holds counts and dates, never a name, an id or a key. On
production only the total and the oldest date: a small number beside a kind could say what one person did.
"""
import os
import re
import subprocess
import sys

from kinds import KINDS, ONCE_TAKEN_DOWN, ON_ITS_DATE, UNLESS_STARRED, that_go

PRODUCTION = 'hnrqxljywcecfucvtyrh'
BUCKETS = ('wmt-v2-files', 'wmt-v2-files-staging')
MOST = 50  # files a run, unless told otherwise
# Kinds that don't wait for the switch go by a date someone was given, and many can share that date. They have their own
# limit, so they never wait behind the others, nor the others behind them.
MOST_WITHOUT_SWITCH = 500


class Stopped(Exception):
    """A reason that is safe to print."""


# The same rule lists the files and checks each one again under its lock. A file taken down goes even if it was starred.
DUE = """
  retention_until <= now() and kind = any(%(kinds)s) and (
    removed_at is not null
    or kind = any(%(on_its_date)s)
    or (kind = any(%(unless_starred)s) and not starred))
"""
COUNT = 'select kind, count(*), min(retention_until)::date from public.files where ' + DUE + ' group by kind order by kind'
LIST = 'select id from public.files where ' + DUE + ' order by retention_until, id limit %(most)s'
LOCK = """
select r2_key, r2_key = space_id::text || '/' || kind || '/' || id::text, kind
  from public.files where id = %(id)s and """ + DUE + ' for update skip locked'
# private.delete_expired_files leaves a starred file alone. A star doesn't keep these, and its object is about to go.
UNSTAR = 'update public.files set starred = false where id = %(id)s and starred'
DELETE = 'select count(*) from private.delete_expired_files(array[%(id)s]::uuid[])'
ALLOWED = """
select kind from public.files group by kind
union select m[1] from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') m
 where c.conrelid = 'public.files'::regclass and c.conname = 'files_kind_check'
"""


def kinds_to_delete(target, ref, event, approved, requested, kinds=None):
    """Which kinds this run may delete; none: it only counts. By hand only when asked to. Production only from main; staging
    from a branch too, by hand, so a change can be tried there first."""
    if event not in ('schedule', 'workflow_dispatch') or (ref != 'refs/heads/main' and not (target == 'staging' and event == 'workflow_dispatch')):
        raise Stopped('Main only.')
    if event != 'schedule' and requested != 'true':
        return []
    return [name for name, kind in (kinds or KINDS).items() if approved == 'true' or not kind.needs_switch]


def rule(names, kinds=None, **more):
    return {'kinds': list(names), 'on_its_date': that_go(ON_ITS_DATE, kinds), 'unless_starred': that_go(UNLESS_STARRED, kinds), **more}


def check_decided(cur, kinds=None):
    cur.execute(ALLOWED)
    unknown = sorted({row[0] for row in cur.fetchall()} - set(kinds or KINDS))
    if unknown:
        raise Stopped('Nobody has decided how long these kinds of file are kept: ' + ', '.join(unknown)
                      + '. Add them to scripts/retention/kinds.py. Nothing was deleted.')


def due(db, names, kinds=None):
    """[(kind, how many, the oldest one's date)], of these kinds. Reads only."""
    cur = db.cursor()
    with db:
        cur.execute('set transaction read only')
        check_decided(cur, kinds)
        cur.execute(COUNT, rule(names, kinds))
        return cur.fetchall()


def process(db, names, remove, most=MOST, kinds=None, deleted=None):
    """Deletes at most `most` files of these kinds, the longest due first. Counts them by kind in `deleted`, as it goes, and
    returns how many it left alone because their key was wrong."""
    deleted = {} if deleted is None else deleted
    cur = db.cursor()
    with db:
        check_decided(cur, kinds)
        cur.execute(LIST, rule(names, kinds, most=most))
        batch = [row[0] for row in cur.fetchall()]
    wrong = 0
    for file_id in batch:
        # Checked again under a lock: a star or a change since the list wins, or waits for this transaction. One file at a
        # time, so hundreds of rows are never locked over HTTP.
        with db:
            cur.execute(LOCK, rule(names, kinds, id=file_id))
            row = cur.fetchone()
            if not row:
                continue
            key, key_is_right, kind = row
            if not key_is_right:
                wrong += 1  # Never delete an object whose name isn't this row's own.
                continue
            cur.execute(UNSTAR, {'id': file_id})
            remove(key)
            cur.execute(DELETE, {'id': file_id})
            if cur.fetchone()[0] != 1:
                raise Stopped('A file left storage but its row did not go. The next run tries it again.')
            deleted[kind] = deleted.get(kind, 0) + 1
    return wrong


def r2(method, path):
    account = os.environ['R2_ACCOUNT_ID']
    if not re.fullmatch('[0-9a-f]{32}', account):
        raise ValueError('Invalid account')
    result = subprocess.run([
        'curl', '-s', '--max-time', '10', '-o', '/dev/null', '-w', '%{http_code}',
        '-X', method, '--aws-sigv4', 'aws:amz:auto:s3', '--user',
        os.environ['R2_ACCESS_KEY_ID'] + ':' + os.environ['R2_SECRET_ACCESS_KEY'],
        'https://' + account + '.r2.cloudflarestorage.com/' + path,
    ], capture_output=True, check=False, text=True, env={'PATH': os.environ['PATH']})
    return result.stdout  # '000' when it couldn't connect. Never raise the command itself: it holds the key.


def remover(bucket):
    def remove(key):
        # A previous run may have removed the object before a database rollback.
        if r2('DELETE', bucket + '/' + key) not in ('200', '204', '404'):
            raise Stopped('Storage refused to delete a file. Its row is kept, and the next run tries again.')
    return remove


def bucket_for(target, project):
    """Production's project goes with production's bucket, and with no other."""
    if target not in ('staging', 'production') or (target == 'production') != (project == PRODUCTION):
        raise ValueError('Wrong project')
    return BUCKETS[0] if target == 'production' else BUCKETS[1]


def most_from(text):
    if not re.fullmatch(r'[1-9][0-9]{0,2}', text or str(MOST)):
        raise Stopped('The most files a run can take is a number from 1 to 999.')
    return int(text or MOST)


def say(title, counts, by_kind, oldest=None):
    print(f'{title}: {sum(counts.values())}' + (f', the oldest due since {oldest}' if oldest else ''))
    for kind in sorted(counts) if by_kind else ():
        print(f'  {kind}: {counts[kind]}')


def main():
    import psycopg2
    env = os.environ
    names = kinds_to_delete(env.get('TARGET'), env['GITHUB_REF'], env['GITHUB_EVENT_NAME'], env.get('APPROVED'), env.get('REQUESTED'))
    bucket = bucket_for(env.get('TARGET'), env['PROJECT_REF'])
    most = most_from(env.get('MOST'))
    db = psycopg2.connect(env['DB_URL'], connect_timeout=10, options='-c statement_timeout=10000')
    try:
        by_kind = env['TARGET'] != 'production'
        waiting = due(db, list(KINDS))
        say('Files past their date', {kind: n for kind, n, _ in waiting}, by_kind, min((oldest for *_, oldest in waiting), default=None))
        if not names:
            print(f'Only counted. Nothing was deleted. A run that deletes takes at most {most}, the longest due first.')
            return 0
        other = next(b for b in BUCKETS if b != bucket)
        if r2('GET', bucket + '?list-type=2&max-keys=0') != '200' or r2('GET', other + '?list-type=2&max-keys=0') != '403':
            raise Stopped('The storage key must open this bucket and not the other one.')
        deleted, wrong = {}, 0
        groups = [([k for k in names if KINDS[k].needs_switch], most), ([k for k in names if not KINDS[k].needs_switch], MOST_WITHOUT_SWITCH)]
        try:
            for group, limit in groups:
                wrong += process(db, group, remover(bucket), limit, deleted=deleted) if group else 0
        finally:  # Said even when the run stops halfway.
            say('Deleted', deleted, by_kind)
        print('Still due:', sum(n for _, n, _ in due(db, names)))
        if wrong:
            print('Left alone, because their name in storage is not the one their row should have:', wrong)
        return 1 if wrong else 0
    finally:
        db.close()


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Stopped as reason:
        print('Stopped:', reason)
        sys.exit(1)
    except Exception as error:  # noqa: BLE001 - a traceback could show the database address or a key
        print('Stopped. Check the project, the bucket and the database.', type(error).__name__)
        sys.exit(1)
