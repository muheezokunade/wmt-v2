#!/usr/bin/env python3
"""OLD-COPY: does the copy hold every row the source had?

    compare.py <source-counts.csv> <dump-counts.csv> <restored-counts.csv> <copy-failed.txt> <held-names.log>

Two checks for every table:
  1. The dump itself (rows in its COPY data) against the source's count. This one decides: a table short here is lost.
     It doesn't depend on what the throwaway database can hold.
  2. The restored table against the source. A difference is explained only where pg_restore said it couldn't load that
     table's data (the old auth and storage tables are older than the throwaway Supabase's own), and the dump holds all of
     its rows; any other difference fails, so a quiet loss can't pass.
With COPY_QUIET set, tables are numbered in the log and their names go to <held-names.log> (encrypted by lib.sh).
"""
import csv
import os
import sys

src_f, dump_f, restored_f, failed_f, held_f = sys.argv[1:6]
quiet = bool(os.environ.get("COPY_QUIET"))
read = lambda f: {r[0]: int(r[1]) for r in csv.reader(open(f)) if r}
src, dump, restored = read(src_f), read(dump_f), read(restored_f)
failed = {line.strip() for line in open(failed_f) if line.strip()}
held = open(held_f, "a")
names = {t: i for i, t in enumerate(sorted(src), 1)}


def say(t):
    if quiet:
        held.write(f"table {names[t]}: {t}\n")
        return f"table {names[t]}"
    return t


lost, explained, bad = [], [], []
for t, n in sorted(src.items()):
    d, r = dump.get(t, 0), restored.get(t)
    if d != n:
        lost.append(t)
        print(f"::error::{say(t)}: source {n} rows, the copy holds {d}")
    elif r != n:
        if t.split(".", 1)[-1].strip('"') in failed:
            explained.append(t)
            print(f"::warning::{say(t)}: the throwaway database couldn't load it ({'missing' if r is None else r} rows);"
                  f" the copy holds all {n}")
        else:
            bad.append(t)
            print(f"::error::{say(t)}: source {n} rows, restored {'missing' if r is None else r}, with no load error")
print(f"Tables: {len(src)} at the source; {len(src) - len(lost)} whole in the copy itself;"
      f" {len(src) - len(lost) - len(explained) - len(bad)} restored with the same count"
      f"{f', {len(explained)} the throwaway database could not load' if explained else ''}")
sys.exit(1 if lost or bad else 0)
