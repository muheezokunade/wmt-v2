"""No managed schema change may silently discard a nonempty COPY."""
import subprocess
import sys

empty = 'COPY auth.flow_state (new_field) FROM stdin;\n\\.\n'
rows = 'COPY auth.users (id) FROM stdin;\nfixture\n\\.\n'
app = empty.replace('auth.flow_state', 'public.example')
result = subprocess.run([sys.executable, 'scripts/backup/archive.py'],
                        input=empty+rows+app, capture_output=True, text=True)
assert result.returncode == 0, result.stderr
assert result.stdout == rows+app
print('Archive COPY regression passed')

from tempfile import TemporaryDirectory
from pathlib import Path
with TemporaryDirectory() as tmp:
    catalog = Path(tmp) / 'catalog'
    catalog.write_text('auth.users.id\nauth.users.email\n')
    header = 'COPY "auth"."users" ("id", "extra", "email") FROM stdin;\n'
    def transform(extra):
        return subprocess.run([sys.executable, 'scripts/backup/archive.py', str(catalog)],
                              input=header+'1\t'+extra+'\tfixture\n\\.\n', capture_output=True, text=True)
    clean = transform('\\N')
    assert clean.returncode == 0 and clean.stdout == 'COPY "auth"."users" ("id", "email") FROM stdin;\n1\tfixture\n\\.\n'
    blocked = transform('private-value')
    assert blocked.returncode != 0 and 'private-value' not in blocked.stderr
print('Managed column drift regression passed')
