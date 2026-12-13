"""Skip only zero-row managed COPYs. Never translate columns or skip a record."""
import re
import sys

source = sys.stdin.buffer
target = sys.stdout.buffer
for line in source:
    if re.fullmatch(rb'COPY "?(auth|storage)"?[.]"?[a-z_]+"? .* FROM stdin;\n', line):
        first = next(source)
        if first == b'\\.\n':
            continue
        target.write(line)
        target.write(first)
        for row in source:
            target.write(row)
            if row == b'\\.\n':
                break
    else:
        target.write(line)
