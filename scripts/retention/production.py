"""Production retention. Keep member identifiers and object names out of logs."""
import os
import re
import subprocess
import sys

eligible_key = """
select r2_key from public.files
where id=%s and retention_until <= now()
  and kind in ('reflection_note','buddy_note','post_voice_note','donation_proof')
  and (kind='donation_proof' or not starred)
  and r2_key=space_id::text || '/' || kind || '/' || id::text
for update skip locked
"""


def apply_allowed(ref, event, approved, requested):
    if ref != 'refs/heads/main' or event not in ('schedule', 'workflow_dispatch'):
        raise ValueError('Main only')
    return approved == 'true' and (event == 'schedule' or requested == 'true')


def process(db, apply, remove):
    cur = db.cursor()
    if not apply:
        with db:
            cur.execute('set transaction read only')
            cur.execute('select count(*) from private.files_due_for_deletion(500)')
            return cur.fetchone()[0]

    with db:
        cur.execute('select id from private.files_due_for_deletion(500)')
        batch = cur.fetchall()
    deleted = 0
    for (file_id,) in batch:
        # Re-check after listing. A concurrent star either wins or waits for
        # this transaction. Never leave hundreds of rows locked over HTTP.
        with db:
            cur.execute(eligible_key, (file_id,))
            row = cur.fetchone()
            if not row:
                continue
            remove(row[0])
            cur.execute('select count(*) from private.delete_expired_files(array[%s]::uuid[])', (file_id,))
            if cur.fetchone()[0] != 1:
                raise RuntimeError('Unexpected file count')
            deleted += 1
    return deleted


def r2(method, path):
    account = os.environ['R2_ACCOUNT_ID']
    if not re.fullmatch('[0-9a-f]{32}', account):
        raise ValueError('Invalid account')
    result = subprocess.run([
        'curl', '-s', '--max-time', '10', '-o', '/dev/null', '-w', '%{http_code}',
        '-X', method, '--aws-sigv4', 'aws:amz:auto:s3', '--user',
        os.environ['R2_ACCESS_KEY_ID'] + ':' + os.environ['R2_SECRET_ACCESS_KEY'],
        'https://' + account + '.r2.cloudflarestorage.com/' + path,
    ], capture_output=True, check=True, text=True, env={'PATH': os.environ['PATH']})
    return result.stdout


def remove_object(key):
    # A previous run may have removed the object before a database rollback.
    if r2('DELETE', 'wmt-v2-files/' + key) not in ('200', '204', '404'):
        raise RuntimeError('R2 deletion failed')


def main():
    import psycopg2
    env = os.environ
    apply = apply_allowed(env['GITHUB_REF'], env['GITHUB_EVENT_NAME'],
                          env.get('APPROVED'), env.get('REQUESTED'))
    if env['PROJECT_REF'] != 'hnrqxljywcecfucvtyrh':
        raise ValueError('Wrong project')
    db = psycopg2.connect(env['DB_URL'], connect_timeout=10, options='-c statement_timeout=10000')
    try:
        with db:
            cur = db.cursor()
            cur.execute("select to_regclass('public.files') is not null")
            if not cur.fetchone()[0] and not apply:
                print('Pre-launch project. No file schema available.')
                return
        if apply:
            if r2('GET', 'wmt-v2-files?list-type=2&max-keys=0') != '200' or \
               r2('GET', 'wmt-v2-files-staging?list-type=2&max-keys=0') != '403':
                raise RuntimeError('Bucket scope check failed')
        count = process(db, apply, remove_object)
        print('Deleted' if apply else 'Dry run, eligible in first batch', count)
    finally:
        db.close()


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        sys.exit('File retention stopped. Check project, bucket scope and database. ' + type(exc).__name__)
