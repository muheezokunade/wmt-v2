"""Adapt managed COPY headers to the disposable stack. Refuse any value loss."""
from pathlib import Path
import re
import sys

source = sys.stdin.buffer
target = sys.stdout.buffer
catalog = set(Path(sys.argv[1]).read_bytes().splitlines()) if len(sys.argv) > 1 else None
header = re.compile(rb'COPY ("?(?:auth|storage)"?[.]"?[a-z0-9_]+"?) [(]([a-z0-9_", ]+)[)] FROM stdin;\n')
for line in source:
    match = header.fullmatch(line)
    if not match:
        target.write(line)
        continue
    table, fields = match.groups()
    names = [name.strip() for name in fields.split(b',')]
    retained = []
    missing = []
    for index, name in enumerate(names):
        column = (table + b'.' + name).replace(b'"', b'')
        if catalog is None or column in catalog:
            retained.append(index)
        else:
            missing.append(index)
            print('Unavailable local column', column.decode(), file=sys.stderr)
    started = False
    for row in source:
        if row == b'\\.\n':
            if started:
                target.write(row)
            break
        if missing:
            values = row.rstrip(b'\n').split(b'\t')
            if not retained or len(values) != len(names) or any(values[i] != b'\\N' for i in missing):
                sys.exit('Restore blocked. Managed schema mismatch would lose data.')
            row = b'\t'.join(values[i] for i in retained) + b'\n'
        if not started:
            target.write(b'COPY ' + table + b' (' + b', '.join(names[i] for i in retained) + b') FROM stdin;\n')
            started = True
        target.write(row)
    else:
        sys.exit('Truncated managed COPY')
