"""F-17: the real 11pm close is cut halfway. Are everyone's coins right afterwards?

It makes its own throwaway Postgres 16 with every migration and 200 made-up members, and deletes it at the end.
It never connects anywhere else. Usage: python3 scripts/resilience/close_cut.py

  1. The close's connection is killed after 100 of 200 members.
  2. The whole database server crashes after 100 of 200 members.
  3. A second close starts while the first is still running.

After each: nothing half-paid, the next run finishes, every coin total is what the rules say, and one more run adds nothing.
"""
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import time

ROOT = pathlib.Path(__file__).resolve().parents[2]
BIN = os.getenv('PG_BIN', '/usr/lib/postgresql/16/bin')
WORK = pathlib.Path(tempfile.mkdtemp(prefix='close-cut-'))
PORT = '55443'
ENV = {'PATH': os.environ['PATH'], 'LC_ALL': 'C.UTF-8'}
AT_CLOSE = "set wmt.test_now = '2027-03-10 22:01+00';"  # 23:01 in Lagos
CLOSE = "select private.run_job('wmt-close-due-days');"

# Counts only: no ids and no names reach the log.
STATE = """
select (select count(*) from public.day_results),
       (select count(*) from public.coin_ledger),
       (select count(*) from public.xp_ledger);"""
WRONG = """
select count(*) from public.f17_expected e
  full join (select user_id, sum(amount) as coins from public.coin_ledger group by 1) l using (user_id)
  full join (select user_id, coins from public.member_stats) s using (user_id)
 where coalesce(e.coins, 0) <> coalesce(l.coins, 0) or coalesce(e.coins, 0) <> coalesce(s.coins, 0);"""
TWICE = "select count(*) from (select user_id, key from public.coin_ledger group by 1, 2 having count(*) > 1) x;"
LEDGER_OK = "select public.read_ledger_integrity() ->> 'ok';"


def server(*command, check=True):
    """The database's own programs; they refuse to run as root."""
    args = list(command)
    if os.geteuid() == 0:
        args = ['setpriv', '--reuid=nobody', '--regid=nogroup', '--clear-groups'] + args
    return subprocess.run(args, env=ENV, check=check, stdout=subprocess.DEVNULL, stdin=subprocess.DEVNULL)


def start_server():
    # fsync stays on: a crash is only a fair test when the server really saves.
    server(BIN + '/pg_ctl', '-D', f'{WORK}/data', '-l', f'{WORK}/log', '-w',
           '-o', f"-p {PORT} -k {WORK} -c listen_addresses=''", 'start')


def psql(database):
    return ['psql', '-XqAt', '-h', str(WORK), '-p', PORT, '-U', 'postgres', '-d', database, '-v', 'ON_ERROR_STOP=1']


def sql(database, statement):
    result = subprocess.run(psql(database), input=statement, env=ENV, text=True, capture_output=True, timeout=120)
    if result.returncode:
        raise RuntimeError(result.stderr.strip())
    return result.stdout.strip()


def close(database):
    sql(database, AT_CLOSE + CLOSE)


def expect(what, got, wanted):
    if got != wanted:
        raise AssertionError(f'{what}: got {got}, expected {wanted}')


def halfway(database):
    """Start the close and return once 100 of the 200 members are closed and not yet saved."""
    holder = subprocess.Popen(psql(database), env=ENV, text=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    holder.stdin.write("select pg_advisory_lock(17, 17);\nselect 'held';\n")
    holder.stdin.flush()
    while holder.stdout.readline().strip() != 'held':
        if holder.poll() is not None:
            raise RuntimeError('Could not hold the halfway point')
    job = subprocess.Popen(psql(database), env=ENV, text=True, stdin=subprocess.PIPE,
                           stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    job.stdin.write("set f17.stop_halfway = 'on';" + AT_CLOSE + CLOSE + '\n')
    job.stdin.close()
    job.stdin = None
    waiting = f"select pid from pg_stat_activity where datname = '{database}' and wait_event = 'advisory';"
    deadline = time.monotonic() + 60
    while not (pid := sql(database, waiting)):
        if job.poll() is not None or time.monotonic() > deadline:
            raise RuntimeError('The close never reached halfway')
        time.sleep(0.05)
    return holder, job, pid


def recovered(database, since):
    """One more run of the job, as the next minute brings, and everything is right."""
    close(database)
    seconds = time.monotonic() - since
    check_right(database)
    before = sql(database, STATE)
    close(database)
    expect('One more run adds nothing', sql(database, STATE), before)
    return seconds


def check_right(database):
    expect('Days closed', sql(database, STATE).split('|')[0], '200')
    expect('Members with wrong coins', sql(database, WRONG), '0')
    expect('Coins paid twice', sql(database, TWICE), '0')
    expect('Ledger and balances agree', sql(database, LEDGER_OK), 'true')
    expect('Closes still waiting', sql(database, "select count(*) from private.day_close_queue where status <> 'done';"), '0')


def nothing_half_paid(database):
    expect('Days, coins and XP saved by the cut run', sql(database, STATE), '0|0|0')
    expect('Ledger and balances agree after the cut', sql(database, LEDGER_OK), 'true')


def killed_connection(database):
    holder, job, pid = halfway(database)
    cut = time.monotonic()
    expect('Connection killed', sql(database, f'select pg_terminate_backend({pid});'), 't')
    if job.wait(timeout=30) == 0:
        raise AssertionError('The close was not cut')
    holder.kill()
    holder.wait()
    nothing_half_paid(database)
    return recovered(database, cut)


def crashed_server(database):
    holder, job, _ = halfway(database)
    cut = time.monotonic()
    server(BIN + '/pg_ctl', '-D', f'{WORK}/data', '-m', 'immediate', '-w', 'stop')
    if job.wait(timeout=30) == 0:
        raise AssertionError('The close was not cut')
    holder.kill()
    holder.wait()
    start_server()
    if 'was not properly shut down' not in (WORK / 'log').read_text():
        raise AssertionError('The server stopped tidily, so this was not a crash')
    nothing_half_paid(database)
    return recovered(database, cut)


def two_at_once(database):
    holder, job, _ = halfway(database)
    since = time.monotonic()
    close(database)  # the second one: it must leave the first alone
    nothing_half_paid(database)
    holder.kill()  # let the first one go on
    holder.wait()
    if job.wait(timeout=60) != 0:
        raise AssertionError('The first close failed: ' + job.stderr.read())
    return recovered(database, since)


def the_check_can_fail(database):
    """Pay one member twice and take one coin row away: both must be noticed."""
    close(database)
    check_right(database)
    for name, damage in (
        ('a coin paid twice', "insert into public.coin_ledger (space_id, user_id, amount, reason, key, day) "
                              "select space_id, user_id, amount, reason, key || ':again', day from public.coin_ledger limit 1;"),
        ('a lost coin', "set session_replication_role = replica; delete from public.coin_ledger "
                        "where id = (select id from public.coin_ledger where amount = 3 order by id limit 1);"),
    ):
        copy = 'damaged'
        sql('postgres', f'drop database if exists {copy};')
        sql('postgres', f'create database {copy} template {database};')
        sql(copy, damage)
        try:
            check_right(copy)
        except AssertionError:
            continue
        raise AssertionError('The check missed ' + name)


def build():
    if os.geteuid() == 0:
        shutil.chown(WORK, 'nobody', 'nogroup')
    server(BIN + '/initdb', '-D', f'{WORK}/data', '-U', 'postgres', '-A', 'trust')
    start_server()
    sql('postgres', 'create database seeded;')
    sql('seeded', (ROOT / 'scripts/security/supabase-stub.sql').read_text())
    for path in sorted((ROOT / 'supabase/migrations').glob('*.sql')):
        # pg_cron isn't in a plain Postgres; the stub provides cron.schedule instead.
        text = re.sub(r'(?im)^\s*create extension if not exists pg_cron[^;]*;', '-- pg_cron skipped locally', path.read_text())
        try:
            sql('seeded', text)
        except RuntimeError as error:
            raise RuntimeError(f'{path.name}: {error}') from None
    sql('seeded', (ROOT / 'scripts/resilience/close-seed.sql').read_text())


def main():
    if os.geteuid() != 0 and not os.access(BIN + '/initdb', os.X_OK):
        sys.exit('Needs Postgres 16. Set PG_BIN to its bin folder.')
    try:
        build()
        for name, scenario in (
            ('The check itself: it notices a double payment and a lost coin', the_check_can_fail),
            ('Connection killed halfway through the close', killed_connection),
            ('Server crashed halfway through the close', crashed_server),
            ('A second close while the first is running', two_at_once),
        ):
            sql('postgres', 'drop database if exists cut;')
            sql('postgres', 'create database cut template seeded;')
            seconds = scenario('cut')
            print(f'PASS  {name}' + (f': all right again after {seconds:.1f} s' if seconds else ''), flush=True)
    finally:
        server(BIN + '/pg_ctl', '-D', f'{WORK}/data', '-m', 'fast', 'stop', check=False)
        shutil.rmtree(WORK, ignore_errors=True)


if __name__ == '__main__':
    main()
