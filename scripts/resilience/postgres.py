"""Disposable CLI stack only. No hosted database configuration."""
import os
import secrets
import subprocess
import time

if os.getenv('RUNNER_ENVIRONMENT') != 'github-hosted':
    raise SystemExit('Requires disposable GitHub runner')
port = subprocess.check_output(['docker', 'port', 'supabase_db_wmt-v2', '5432/tcp'], text=True)
assert ':54322' in port
cmd = ['psql', '-XqAtw', '-h', '127.0.0.1', '-p', '54322', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1']
role = 'f17_fixture'
password = secrets.token_hex(24)


def connection(user):
    return dict(args=cmd + ['-U', user], text=True,
                env={'PATH': os.environ['PATH'], 'PGCONNECT_TIMEOUT': '3', 'LC_ALL': 'C',
                     'PGPASSWORD': password if user == role else 'postgres'})


def sql(statement, user='postgres', error=None):
    result = subprocess.run(**connection(user), input=statement, capture_output=True, timeout=15)
    if error:
        assert result.returncode and error in result.stderr, 'Expected ' + error
    elif result.returncode:
        raise RuntimeError(result.stderr.replace(password, '[fixture]'))
    return result.stdout.strip()


def disconnect(statement, user='postgres'):
    with subprocess.Popen(**connection(user), stdin=subprocess.PIPE, stdout=subprocess.PIPE) as proc:
        proc.stdin.write(statement + "\nselect 'ready';\n")
        proc.stdin.flush()
        assert proc.stdout.readline().strip() == 'ready'
        if user == role:
            sql('select 1;', role, 'too many connections')
        proc.kill()
        proc.wait()


def elapsed(label, start):
    print(label, round((time.monotonic() - start)*1000), 'ms', flush=True)


assert sql('select count(*) from auth.users;') == '0'
sql(f"create role {role} login connection limit 1 password '{password}';")
disconnect('begin;', role)
start = time.monotonic()
assert sql('select 1;', role) == '1'
elapsed('Role capacity recovered after disconnect', start)

start = time.monotonic()
sql('begin; create table public.f17_partial(id integer); select 1/0; commit;', error='division by zero')
assert sql("select to_regclass('public.f17_partial') is null;") == 't'
elapsed('Failed migration rolled back', start)

sql("""
insert into auth.users(id,email) values(md5('f17-user')::uuid,'f17@example.test');
insert into public.spaces(id,slug,name) values(md5('f17')::uuid,'f17-local','Local');
insert into public.memberships(space_id,user_id) values(md5('f17')::uuid,md5('f17-user')::uuid);
insert into public.member_plans(space_id,name,amount_kobo) values(md5('f17')::uuid,'Monthly',500000);
insert into public.payments(space_id,user_id,reference,amount_kobo,status)
values(md5('f17')::uuid,md5('f17-user')::uuid,'f17-local',500000,'pending');
""")
work = """
insert into public.day_results(space_id,user_id,day,status,tasks_total,tasks_done,pct,closed_at)
values(md5('f17')::uuid,md5('f17-user')::uuid,'2027-03-10','met',10,8,80,'2027-03-10 23:00+01');
insert into public.coin_ledger(space_id,user_id,amount,reason,key)
values(md5('f17')::uuid,md5('f17-user')::uuid,10,'Fixture','f17-local');
"""
state = """select (select count(*) from public.day_results where space_id=md5('f17')::uuid),
(select count(*) from public.coin_ledger where key='f17-local');"""
disconnect('begin;' + work)
start = time.monotonic()
assert sql(state) == '0|0'
sql('begin;' + work + 'commit;')
assert sql(state) == '1|1'
elapsed('Interrupted day and coin writes rolled back then retried once', start)

success = """select public.apply_payment_success('f17-local',
'{"status":"success","amount":500000,"currency":"NGN","channel":"bank_transfer","paid_at":"2027-03-15T10:00:00Z"}');"""
reverse = "select public.apply_payment_reversal('f17-local','chargeback',500000);"
assert sql(success) == 'applied'
assert sql(success) == 'already'
assert sql(reverse) == 'applied'
assert sql(reverse) == 'already'
status = "select status from public.payments where reference='f17-local';"
assert sql(status) == 'reversed'
print('Delayed success after reversal returned', sql(success), flush=True)
assert sql(status) == 'reversed', 'Late success reopened a reversed payment'
