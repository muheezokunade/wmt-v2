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
