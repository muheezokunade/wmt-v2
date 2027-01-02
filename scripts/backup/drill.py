"""Compare the source pg_dump snapshot with loopback before sign-in or tests."""
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
import re
import subprocess
import sys


@dataclass
class Report:
    rows: dict = field(default_factory=dict)
    stats: dict = field(default_factory=dict)
    ledger: dict = field(default_factory=Counter)


def snapshot(stream):
    report = Report()
    for line in stream:
        if not line.startswith(b'COPY '):
            continue
        header = re.fullmatch(rb'COPY (\w+\.\w+) \(([\w, ]+)\) FROM stdin;\n', line.replace(b'"', b''))
        if not header:
            raise ValueError('Unsupported COPY header')
        name = header[1].decode()
        columns = header[2].decode().split(', ')
        if name in report.rows:
            raise ValueError('Duplicate table')
        report.rows[name] = 0
        for row in stream:
            if row == b'\\.\n':
                break
            report.rows[name] += 1
            if name in ('public.member_stats', 'public.coin_ledger'):
                record = dict(zip(columns, row.rstrip(b'\n').decode().split('\t'), strict=True))
                key = (record['space_id'], record['user_id'])
                if name == 'public.member_stats':
                    report.stats[key] = tuple(int(record[k]) for k in ('coins', 'streak', 'best_streak'))
                else:
                    report.ledger[key] += int(record['amount'])
        else:
            raise ValueError('Truncated COPY')
    if not {'public.member_stats', 'public.coin_ledger'} <= report.rows.keys():
        raise ValueError('Missing member or coin data')
    return report


def verify(source, restored):
    for table in sorted(source.rows.keys() | restored.rows.keys()):
        if source.rows.get(table) != restored.rows.get(table):
            raise ValueError('Row count mismatch in ' + table)
    if source.stats != restored.stats:
        raise ValueError('Member balances or streaks differ')
    if dict(source.ledger) != dict(restored.ledger):
        raise ValueError('Ledger totals differ')


def local(sql):
    # Never take a destination URL from the environment. Suppress row diagnostics.
    return subprocess.check_output(
        ['psql', '-XqAt', '-v', 'ON_ERROR_STOP=1',
         'postgresql://supabase_admin:postgres@127.0.0.1:54322/postgres'],
        input=sql, text=True, stderr=subprocess.DEVNULL).splitlines()


def compare(path, quiet=False):
    with (path / 'data.sql').open('rb') as stream:
        source = snapshot(stream)
    restored = Report()
    tables = set(local("""
        select n.nspname || '.' || c.relname from pg_class c
        join pg_namespace n on n.oid=c.relnamespace
        where c.relkind='r' and n.nspname in
          ('public','private','auth','storage','migration','session_guard');
    """))
    # System tables omitted by Supabase are outside the archive. Never omit an app table.
    for name in tables - source.rows.keys():
        if not name.startswith(('auth.', 'storage.')):
            raise ValueError('Missing from archive: ' + name)
    queries = []
    for name, count in source.rows.items():
        if name not in tables and name.startswith(('auth.', 'storage.')) and not count:
            if not quiet:
                print('Empty managed table absent locally:', name)
            restored.rows[name] = 0
            continue
        schema, table = name.split('.')
        queries.append(f"""select '{name}', count(*) from only "{schema}"."{table}";""")
    for row in local('\n'.join(queries)):
        name, count = row.split('|')
        restored.rows[name] = int(count)
    for row in local('select space_id,user_id,coins,streak,best_streak from public.member_stats'):
        space, user, *values = row.split('|')
        restored.stats[space, user] = tuple(map(int, values))
    for row in local('select space_id,user_id,sum(amount) from public.coin_ledger group by 1,2'):
        space, user, total = row.split('|')
        restored.ledger[space, user] = int(total)
    jobs = (path / 'cron-jobs.sql').read_text().count('select cron.schedule(')
    if not jobs or local('select count(*) from cron.job') != [str(jobs)]:
        raise ValueError('Cron count mismatch')
    verify(source, restored)
    broken = local(Path(__file__).with_name('drill-fks.sql').read_text())
    if broken:
        raise ValueError(f'{len(broken)} foreign keys have orphaned rows')
    print('\n'.join(summary(source, restored, jobs, quiet)))


def summary(source, restored, jobs, quiet):
    """What the log says once everything matched. Quiet: production, whose numbers never go in a public log."""
    if quiet:
        return ['MATCH every table has the rows the backup has',
                'MATCH every member has the coins and streaks the backup has',
                'MATCH coin ledger totals and scheduled jobs', 'MATCH no reference points at a missing row']
    lines = ['Foreign keys with orphans: 0']
    for name in sorted(source.rows):
        lines.append(f'MATCH {name} {source.rows[name]} {restored.rows[name]}')
    coins, current, best = (sum(col) for col in zip(*source.stats.values())) if source.stats else (0, 0, 0)
    lines.append(f'MATCH tables={len(source.rows)} rows={sum(source.rows.values())} jobs={jobs} '
          f'ledger={sum(source.ledger.values())} balances={coins} streaks={current} best={best}')
    return lines


if __name__ == '__main__':
    compare(Path(sys.argv[1]), quiet='--quiet' in sys.argv[2:])
