import unittest
from pathlib import Path
from unittest.mock import MagicMock

from production import apply_allowed, process, eligible_key

class Retention(unittest.TestCase):
    def test_production_is_main_only_with_independent_approval(self):
        workflow = Path('.github/workflows/retention.yml').read_text()
        # Production runs in the production environment (public mode). CI-PRIVATE: in private mode there are no environments,
        # and the job starts with the guard that allows only main, started by muheezokunade.
        self.assertRegex(workflow, r"environment: (production|\$\{\{ vars\.CI_MODE != 'private' && 'production' \|\| '' \}\})\n")
        if 'CI_MODE' in workflow:
            self.assertIn('Private mode: production only from main, started by muheezokunade', workflow)
        self.assertIn('vars.RETENTION_PRODUCTION_DELETE', workflow)
        for event in ['workflow_dispatch', 'schedule']:
            with self.assertRaises(ValueError):
                apply_allowed('refs/heads/topic', event, 'true', 'true')
            self.assertFalse(apply_allowed('refs/heads/main', event, '', 'true'))
        self.assertFalse(apply_allowed('refs/heads/main', 'workflow_dispatch', 'true', 'false'))
        self.assertTrue(apply_allowed('refs/heads/main', 'workflow_dispatch', 'true', 'true'))
        self.assertTrue(apply_allowed('refs/heads/main', 'schedule', 'true', 'false'))

    def test_counts_only(self):
        db, remove = MagicMock(), MagicMock()
        cur = db.cursor.return_value
        cur.fetchone.return_value = (5,)
        self.assertEqual(process(db, False, remove), 5)
        remove.assert_not_called()
        self.assertIn('count(*)', cur.execute.call_args.args[0])

    def test_locks_and_rechecks_before_object_delete(self):
        db, remove = MagicMock(), MagicMock()
        cur = db.cursor.return_value
        cur.fetchall.return_value = [('a',), ('b',)]
        cur.fetchone.side_effect = [None, ('fixture',), (1,)]
        self.assertEqual(process(db, True, remove), 1)
        remove.assert_called_once_with('fixture')
        self.assertIn('for update', eligible_key)
        self.assertIn('not starred', eligible_key)
        self.assertIn('retention_until <= now()', eligible_key)

    def test_object_failure_keeps_row(self):
        db, remove = MagicMock(), MagicMock(side_effect=RuntimeError())
        cur = db.cursor.return_value
        cur.fetchall.return_value = [('a',)]
        cur.fetchone.return_value = ('fixture',)
        with self.assertRaises(RuntimeError):
            process(db, True, remove)
        self.assertFalse(any('delete_expired_files' in call.args[0] for call in cur.execute.call_args_list))
