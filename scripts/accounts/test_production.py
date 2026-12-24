import re
import subprocess
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import production
from production import KEY, apply_allowed, r2, why

WORKFLOW = Path('.github/workflows/accounts.yml').read_text()


class Accounts(unittest.TestCase):
    def test_deletes_only_from_main_with_the_switch_on(self):
        for event in ('schedule', 'workflow_dispatch'):
            with self.assertRaises(ValueError):
                apply_allowed('refs/heads/topic', event, 'true', 'true')
            for switch in (None, '', 'false', 'TRUE'):
                self.assertFalse(apply_allowed('refs/heads/main', event, switch, 'true'))
        with self.assertRaises(ValueError):
            apply_allowed('refs/heads/main', 'pull_request', 'true', 'true')
        self.assertTrue(apply_allowed('refs/heads/main', 'schedule', 'true', ''))
        self.assertTrue(apply_allowed('refs/heads/main', 'workflow_dispatch', 'true', 'true'))
        self.assertFalse(apply_allowed('refs/heads/main', 'workflow_dispatch', 'true', 'false'))

    def test_production_has_its_own_switch(self):
        job = re.search(r'\n  production:\n(.*?)(?=\n  [a-z-]+:\n)', WORKFLOW, re.S).group(1)
        self.assertIn('environment: production', job)
        self.assertIn("github.ref == 'refs/heads/main'", job)
        self.assertIn('vars.ACCOUNT_DELETION_PRODUCTION', job)
        self.assertNotIn('vars.ACCOUNT_DELETION ', job)

    def test_the_staging_proof_never_runs_on_production(self):
        job = re.search(r'\n  staging-proof:\n(.*?)(?=\n  [a-z-]+:\n)', WORKFLOW, re.S).group(1)
        self.assertIn('environment: staging', job)
        self.assertNotIn('environment: production', job)
        done = subprocess.run([sys.executable, 'scripts/accounts/staging_proof.py'], capture_output=True, text=True, check=False,
                              env={'PROJECT_REF': 'hnrqxljywcecfucvtyrh', 'DB_URL': 'x'})
        self.assertEqual(done.returncode, 1)
        self.assertNotIn('ok', done.stdout)

    def test_the_reason_never_quotes_the_row(self):
        class Diag:
            table_name, constraint_name = 'family_posts', 'family_posts_author'

        class CheckViolation(Exception):
            pgcode, diag = '23514', Diag

        said = why(CheckViolation('Failing row contains (private words)'))
        self.assertEqual(said, 'CheckViolation 23514 family_posts family_posts_author')

    def test_a_storage_failure_never_raises_the_command(self):
        env = {'R2_ACCOUNT_ID': 'a' * 32, 'R2_ACCESS_KEY_ID': 'k', 'R2_SECRET_ACCESS_KEY': 'sample', 'PATH': '/none'}
        with patch.dict('os.environ', env), patch.object(production.subprocess, 'run') as run:
            run.return_value.stdout = '000'
            self.assertEqual(r2('DELETE', 'x'), '000')
            self.assertFalse(run.call_args.kwargs['check'])
            with self.assertRaises(RuntimeError):
                production.remove_object('x')

    def test_only_a_file_name_we_made(self):
        good = '0' * 36 + '/journal_image/' + 'a' * 36
        self.assertTrue(KEY.fullmatch(good))
        for bad in ('', '../' + good, good + '/x', good + '?x', 'x'):
            self.assertIsNone(KEY.fullmatch(bad))


if __name__ == '__main__':
    unittest.main()
