#!/usr/bin/env python3
"""SLOW-LIST report from scripts/perf/out/*.csv (run.sh's medians).

Usage: report.py [OUT_DIR]
Prints: the 20 slowest at 100 and at 1,000 members (main); calls that grow faster than the members (more than 10 times
as slow at 10 times the members); calls an update makes more than twice as slow (Thursday's against main, then
998100 to 998900 against Thursday's); and the calls over 1 s for a member or 3 s for an admin. A call counts only
where it got through (no error); times under 5 ms are left out of the comparisons, where noise is larger than the change.
"""
import csv, glob, os, sys

out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), 'out')
runs = {}
for f in glob.glob(os.path.join(out, '*.csv')):
    label = os.path.basename(f)[:-4]
    runs[label] = {(r['name'], r['who']): r for r in csv.DictReader(open(f))}

def ms(label, key):
    r = runs.get(label, {}).get(key)
    if not r or not r['median_ms']:
        return None
    return float(r['median_ms'])

def err(label, key):
    r = runs.get(label, {}).get(key)
    return r['error'] if r else 'missing'

def short(name):
    return name.split('(')[0]

def table(title, rows, head):
    print(f'\n## {title}\n')
    if not rows:
        print('None.')
        return
    print('| ' + ' | '.join(head) + ' |')
    print('|' + '---|' * len(head))
    for r in rows:
        print('| ' + ' | '.join(str(x) for x in r) + ' |')

def fmt(v):
    if v is None:
        return '-'
    return f'{v / 1000:.2f} s' if v >= 1000 else f'{v:.1f} ms'

for n in (100, 1000):
    label = f'main-{n}'
    if label not in runs:
        continue
    rows = sorted(runs[label].values(), key=lambda r: -float(r['median_ms'] or 0))[:20]
    table(f'The 20 slowest on main, {n} members', [
        (i + 1, short(r['name']), r['who'], fmt(float(r['median_ms'])), (r['error'] or '')[:60]) for i, r in enumerate(rows)],
        ['#', 'call', 'as', 'median', 'error (timed until it stopped)'])

if 'main-100' in runs and 'main-1000' in runs:
    grow = []
    for key in runs['main-1000']:
        a, b = ms('main-100', key), ms('main-1000', key)
        if a is None or b is None or err('main-100', key) or err('main-1000', key) and err('main-1000', key) != 'timeout':
            continue
        if b >= 5 and b > 10 * a:
            grow.append((short(key[0]), key[1], fmt(a), fmt(b), f'{b / a:.0f}x'))
    table('Growing faster than the members (more than 10x at 10x the members)', sorted(grow, key=lambda r: r[0]),
          ['call', 'as', '100 members', '1,000 members', 'growth'])

for n in (100, 1000):
    for before, after in ((f'main-{n}', f'thursday-{n}'), (f'thursday-{n}', f'later-{n}')):
        if before not in runs or after not in runs:
            continue
        worse = []
        for key in runs[after]:
            a, b = ms(before, key), ms(after, key)
            if a is None or b is None or err(before, key) or err(after, key):
                continue
            if b >= 5 and b > 2 * a:
                worse.append((short(key[0]), key[1], fmt(a), fmt(b), f'{b / a:.1f}x'))
        new = [(short(k[0]), k[1], fmt(ms(after, k))) for k in runs[after] if k not in runs[before] and (ms(after, k) or 0) >= 5]
        table(f'{after} against {before}: more than twice as slow', sorted(worse, key=lambda r: r[0]),
              ['call', 'as', before, after, 'change'])
        if new:
            table(f'{after}: new calls over 5 ms', new, ['call', 'as', 'median'])

for n in (100, 1000):
    for stage in ('main', 'thursday', 'later'):
        label = f'{stage}-{n}'
        if label not in runs:
            continue
        over = [(short(r['name']), r['who'], fmt(float(r['median_ms'])), (r['error'] or '')[:40]) for r in runs[label].values()
                if r['median_ms'] and (r['who'] == 'member' and float(r['median_ms']) > 1000
                                       or r['who'] == 'admin' and float(r['median_ms']) > 3000
                                       or r['who'] == 'job' and float(r['median_ms']) > 3000)]
        table(f'{label}: over 1 s for a member, 3 s for an admin or a job', sorted(over, key=lambda r: r[0]),
              ['call', 'as', 'median', 'error'])
