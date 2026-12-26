#!/usr/bin/env python3
"""OLD-COPY: rows per table in a dump's COPY data, read from `pg_restore --data-only -f -` on stdin.
Prints "schema.table,rows" (quoted as pg_dump quotes, the same as counts.sql's format('%I.%I')). Names and counts only."""
import re
import sys

copy = re.compile(r'^COPY ((?:"(?:[^"]|"")+"|[^ ."]+)\.(?:"(?:[^"]|"")+"|[^ ."]+)) .*FROM stdin;$')
counts, table, n = {}, None, 0
for raw in sys.stdin.buffer:
    line = raw.rstrip(b"\n")
    if table is None:
        m = copy.match(line.decode("utf-8", "replace"))
        if m:
            table, n = m.group(1), 0
    elif line == b"\\.":
        counts[table] = counts.get(table, 0) + n
        table = None
    else:
        n += 1
for t in sorted(counts):
    print(f"{t},{counts[t]}")
