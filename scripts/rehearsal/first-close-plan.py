#!/usr/bin/env python3
"""FRIDAY-CLOSE (Reviewer, #830 29 Dec 20:45): when each scheduled job falls due on the made-up clock.

    first-close-plan.py <jobs.tsv> <from> <to> <step-minutes> <cron-time-zone>

<jobs.tsv> has one line per active job: its number, name and schedule, tab-separated, as cron.job holds them. <from> and
<to> are ISO times with an offset. The clock moves from <from> to <to> in steps; at each step every job whose schedule
matches a minute since the previous step (or <from> itself, at the first) is due once, in the order the jobs were made.
A job due at several minutes inside one step runs once: the jobs here all catch up on whatever is due.

Prints one line per step: the time (UTC, ISO), a tab, and the due jobs' numbers separated by commas (empty if none).
Exits 2 naming the job if a schedule can't be read (pg_cron's "N seconds" form, or "$" for the last day of the month),
so the walk never quietly skips a job.
"""
import sys
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

LIMITS = [(0, 59), (0, 23), (1, 31), (1, 12), (0, 7)]


def field(text, lo, hi):
    out = set()
    for part in text.split(','):
        step = 1
        if '/' in part:
            part, s = part.split('/', 1)
            step = int(s)
            if step < 1:
                raise ValueError(text)
        if part == '*':
            a, b = lo, hi
        elif '-' in part:
            a, b = (int(x) for x in part.split('-', 1))
        else:
            a = int(part)
            b = hi if step > 1 else a
        if a < lo or b > hi or a > b:
            raise ValueError(text)
        out.update(range(a, b + 1, step))
    return out


def parse(schedule):
    parts = schedule.split()
    if len(parts) != 5:
        raise ValueError(schedule)
    sets = [field(p, lo, hi) for p, (lo, hi) in zip(parts, LIMITS)]
    if 7 in sets[4]:
        sets[4].add(0)
    dom_any, dow_any = parts[2] == '*', parts[4] == '*'
    return sets, dom_any, dow_any


def matches(spec, t):
    (mins, hours, doms, mons, dows), dom_any, dow_any = spec
    if t.minute not in mins or t.hour not in hours or t.month not in mons:
        return False
    dom_ok = t.day in doms
    dow_ok = (t.isoweekday() % 7) in dows
    if dom_any or dow_any:   # as cron: both must hold unless one is '*', then the other decides
        return dom_ok and dow_ok
    return dom_ok or dow_ok


def main():
    jobs_file, start, end, step, tz = sys.argv[1:6]
    zone = ZoneInfo('UTC' if tz in ('', 'GMT', 'UTC') else tz)
    jobs = []
    with open(jobs_file) as f:
        for line in f:
            line = line.rstrip('\n')
            if not line:
                continue
            num, name, schedule = line.split('\t')
            try:
                jobs.append((num, parse(schedule)))
            except ValueError:
                print(f'Cannot read the schedule of {name}', file=sys.stderr)
                sys.exit(2)
    t0 = datetime.fromisoformat(start).astimezone(timezone.utc)
    t1 = datetime.fromisoformat(end).astimezone(timezone.utc)
    step = timedelta(minutes=int(step))
    prev, t = None, t0
    while t <= t1:
        minutes = [t] if prev is None else [prev + timedelta(minutes=i) for i in range(1, int((t - prev).total_seconds() // 60) + 1)]
        due = [num for num, spec in jobs if any(matches(spec, m.astimezone(zone)) for m in minutes)]
        print(f"{t.strftime('%Y-%m-%dT%H:%M:%S+00:00')}\t{','.join(due)}")
        prev, t = t, t + step


if __name__ == '__main__':
    main()
