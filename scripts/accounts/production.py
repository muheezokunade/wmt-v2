"""Delete the production accounts whose members asked (You > Settings > Delete my account).

For each one: their files leave storage first, then the account and everything that was theirs. Payment records stay
without the person (DEC-32). One account that can't be deleted never stops the others, and waits for the next night.

The log is public: it holds counts and database rule names, never who.
"""
import os
import re
import subprocess
import sys

PROJECT = 'hnrqxljywcecfucvtyrh'
KEY = re.compile(r'[0-9a-f-]{36}/[a-z_]+/[0-9a-f-]{36}')

# Someone who is the only owner of a group waits for a person: deleting them would leave it with nobody in charge.
ONLY_OWNER = """
select exists (
  select 1 from public.memberships m
   where m.user_id = %s and m.role = 'owner' and m.status = 'active'
     and not exists (select 1 from public.memberships o
                      where o.space_id = m.space_id and o.user_id <> m.user_id and o.role = 'owner' and o.status = 'active'))
"""


def apply_allowed(ref, event, approved, requested):
    """Delete only from main, only with Muheez's switch on, and by hand only when asked to."""
    if ref != 'refs/heads/main' or event not in ('schedule', 'workflow_dispatch'):
        raise ValueError('Main only')
    return approved == 'true' and (event == 'schedule' or requested == 'true')


def why(error):
    """What went wrong, with no value from the row: a database error's own message can quote the member's words."""
    diag = getattr(error, 'diag', None)
    parts = [type(error).__name__, getattr(error, 'pgcode', None),
             getattr(diag, 'table_name', None), getattr(diag, 'constraint_name', None)]
    return ' '.join(p for p in parts if isinstance(p, str))


def delete_one(db, user, remove):
    """True once the account is gone, False if they are a group's only owner."""
    cur = db.cursor()
    with db:
        cur.execute(ONLY_OWNER, (user,))
        if cur.fetchone()[0]:
            return False
        cur.execute('select id, r2_key from private.account_files(%s)', (user,))
        files = cur.fetchall()
    for file_id, key in files:
        if not KEY.fullmatch(key):
            raise ValueError('Unexpected file name')
        remove(key)  # Already gone counts as gone, so a night that stopped halfway can be finished.
        with db:
            cur.execute('select private.forget_file(%s)', (file_id,))
    with db:
        cur.execute('select private.delete_account(%s)', (user,))
        if cur.fetchone()[0] is not True:
            raise RuntimeError('Not deleted')
    return True


def process(db, apply, remove, limit):
    """Counts: waiting, deleted, held (a group's only owner), failed. Over the limit, nobody is deleted."""
    cur = db.cursor()
    with db:
        cur.execute('select count(*) from public.profiles where deletion_requested_at is not null')
        waiting = cur.fetchone()[0]
    result = {'waiting': waiting, 'deleted': 0, 'held': 0, 'failed': 0, 'reasons': []}
    if not apply:
        return result
    if waiting > limit:
        result['reasons'].append(f'More than {limit} accounts are waiting, so none was deleted. Check why first.')
        result['failed'] = waiting
        return result
    with db:
        cur.execute('select user_id from private.accounts_due_for_deletion(%s)', (limit,))
        users = [row[0] for row in cur.fetchall()]
    for user in users:
        try:
            result['deleted' if delete_one(db, user, remove) else 'held'] += 1
        except Exception as error:  # noqa: BLE001 - the next person must not wait for this one
            result['failed'] += 1
            result['reasons'].append(why(error))
    return result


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


def remove_object(key):
    if r2('DELETE', 'wmt-v2-files/' + key) not in ('200', '204', '404'):
        raise RuntimeError('Storage refused')


def main():
    import psycopg2
    env = os.environ
    apply = apply_allowed(env['GITHUB_REF'], env['GITHUB_EVENT_NAME'], env.get('APPROVED'), env.get('REQUESTED'))
    if env['PROJECT_REF'] != PROJECT:
        raise ValueError('Wrong project')
    if apply and (r2('GET', 'wmt-v2-files?list-type=2&max-keys=0') != '200'
                  or r2('GET', 'wmt-v2-files-staging?list-type=2&max-keys=0') != '403'):
        raise RuntimeError('Bucket scope check failed')
    db = psycopg2.connect(env['DB_URL'], connect_timeout=10, options='-c statement_timeout=30000')
    try:
        result = process(db, apply, remove_object, int(env.get('LIMIT') or 20))
    finally:
        db.close()
    print('Deleting is', 'on.' if apply else 'off: this run only counts.')
    print(f"Waiting {result['waiting']} · deleted {result['deleted']} · "
          f"held, a group's only owner {result['held']} · failed {result['failed']}")
    for reason in sorted(set(result['reasons'])):
        print('Reason:', reason)
    return 1 if result['failed'] else 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception as error:  # noqa: BLE001 - a traceback could show the database address
        print('Stopped:', why(error))
        sys.exit(1)
