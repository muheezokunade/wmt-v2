"""Regression checks for the staging drill. No database or network."""
from io import BytesIO
from drill import snapshot, verify

data = b'''COPY "public"."member_stats" ("user_id", "space_id", "coins", "streak", "best_streak") FROM stdin;
a	s	7	2	4
b	s	3	1	5
\\.
COPY public.coin_ledger (space_id, user_id, amount) FROM stdin;
s	x	10
\\.
COPY private.empty (id) FROM stdin;
\\.
'''
expected = snapshot(BytesIO(data))
verify(expected, snapshot(BytesIO(data)))
for changed in (data.replace(b'7\t2', b'8\t2').replace(b'3\t1', b'2\t1'),
                data.replace(b'2\t4', b'1\t4').replace(b'1\t5', b'2\t5'),
                data.replace(b'x\t10', b'x\t11'), data[:data.index(b'COPY private')],
                data[:-3], data.replace(b'x\t10', b'x\t10\ns\ty\t0')):
    try:
        verify(expected, snapshot(BytesIO(changed)))
    except ValueError:
        continue
    raise AssertionError('Missed restore drift')
print('Restore drift checks passed')
