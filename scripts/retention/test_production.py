import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import production
from kinds import KINDS, ON_ITS_DATE, ONCE_TAKEN_DOWN, UNLESS_STARRED, Kind, that_go
from production import BUCKETS, PRODUCTION, Stopped, bucket_for, due, kinds_to_delete, most_from, process, r2, remover, say

MAIN = 'refs/heads/main'
EVERY = list(KINDS)
CONSTRAINT = [(k,) for k in KINDS]
WITH_ONE_FREE = {**KINDS, 'dated_shot': Kind(ON_ITS_DATE, needs_switch=False)}


def database(batch, one_by_one, kinds=CONSTRAINT):
    db = MagicMock()
    cur = db.cursor.return_value
    cur.fetchall.side_effect = [kinds, [(i,) for i in batch]]
    cur.fetchone.side_effect = one_by_one
    return db, cur


class WhatMayBeDeleted(unittest.TestCase):
    def test_each_environment_has_its_own_switch(self):
        workflow = Path(__file__).parents[2].joinpath('.github/workflows/retention.yml').read_text()
        production_job, staging_job = workflow.split('  production:\n')[1].split('  end-to-end:\n')[0], workflow.split('  retention:\n')[1]
        self.assertIn('environment: production', production_job)
        self.assertIn('APPROVED: ${{ vars.RETENTION_PRODUCTION_DELETE }}', production_job)
        self.assertIn('environment: staging', staging_job)
        self.assertIn('APPROVED: ${{ vars.RETENTION_DELETE }}', staging_job)

    def test_production_only_from_main(self):
        for event in ('workflow_dispatch', 'schedule'):
            with self.assertRaises(Stopped):
                kinds_to_delete('production', 'refs/heads/topic', event, 'true', 'true')
        for event in ('schedule', 'pull_request'):
            with self.assertRaises(Stopped):
                kinds_to_delete('staging', 'refs/heads/topic', event, 'true', 'true')
        self.assertEqual(kinds_to_delete('staging', 'refs/heads/topic', 'workflow_dispatch', 'true', 'true'), EVERY)

    def test_only_with_the_switch_and_by_hand_only_when_asked(self):
        for approved in ('', 'false', 'True', None):
            self.assertEqual(kinds_to_delete('production', MAIN, 'schedule', approved, ''), [])
            self.assertEqual(kinds_to_delete('production', MAIN, 'workflow_dispatch', approved, 'true'), [])
        self.assertEqual(kinds_to_delete('production', MAIN, 'workflow_dispatch', 'true', 'false'), [])
        self.assertEqual(kinds_to_delete('production', MAIN, 'workflow_dispatch', 'true', 'true'), EVERY)
        self.assertEqual(kinds_to_delete('production', MAIN, 'schedule', 'true', ''), EVERY)

    def test_a_kind_that_does_not_wait_for_the_switch(self):
        self.assertEqual(kinds_to_delete('production', MAIN, 'schedule', '', '', WITH_ONE_FREE), ['dated_shot'])
        self.assertEqual(kinds_to_delete('production', MAIN, 'workflow_dispatch', '', 'false', WITH_ONE_FREE), [])

    def test_every_kind_today_waits_for_the_switch(self):
        self.assertTrue(all(kind.needs_switch is True for kind in KINDS.values()))

    def test_only_what_the_privacy_page_promises_goes_by_its_date_alone(self):
        self.assertEqual(that_go(ON_ITS_DATE) + that_go(UNLESS_STARRED), ['donation_proof', 'reflection_note', 'buddy_note'])
        self.assertEqual(len(that_go(ONCE_TAKEN_DOWN)), len(KINDS) - 3)

    def test_the_bucket_goes_with_the_project(self):
        self.assertEqual(bucket_for('production', PRODUCTION), BUCKETS[0])
        self.assertEqual(bucket_for('staging', 'x' * 20), BUCKETS[1])
        for target, project in (('production', 'x' * 20), ('staging', PRODUCTION), (None, PRODUCTION), ('', '')):
            with self.assertRaises(ValueError):
                bucket_for(target, project)

    def test_the_most_a_run_takes(self):
        self.assertEqual([most_from(None), most_from(''), most_from('7'), most_from('999')], [50, 50, 7, 999])
        for wrong in ('0', '-1', '1000', 'all', '5; x', ' '):
            with self.assertRaises(Stopped):
                most_from(wrong)


class WhatTheLogSays(unittest.TestCase):
    def test_production_shows_the_total_and_the_oldest_date_only(self):
        for by_kind, lines in ((False, ['Files: 3, the oldest due since 2026-12-30']),
                               (True, ['Files: 3, the oldest due since 2026-12-30', '  pause_photo: 1', '  post_image: 2'])):
            with patch('builtins.print') as printed:
                say('Files', {'post_image': 2, 'pause_photo': 1}, by_kind, '2026-12-30')
            self.assertEqual([c.args[0] for c in printed.call_args_list], lines)


class HowItIsDeleted(unittest.TestCase):
    def test_a_kind_nobody_decided_on_stops_it_before_anything_goes(self):
        remove = MagicMock()
        for call in (lambda db: due(db, EVERY), lambda db: process(db, EVERY, remove)):
            db, cur = database(['a'], [], CONSTRAINT + [('new_kind',)])
            with self.assertRaisesRegex(Stopped, 'new_kind'):
                call(db)
            self.assertFalse(any('delete' in str(c.args[0]) or 'retention_until' in str(c.args[0]) for c in cur.execute.call_args_list))
        remove.assert_not_called()

    def test_counting_reads_only(self):
        db, cur = database([], [])
        cur.fetchall.side_effect = [CONSTRAINT, [('post_image', 2, '2026-12-30')]]
        self.assertEqual(due(db, EVERY), [('post_image', 2, '2026-12-30')])
        self.assertEqual(cur.execute.call_args_list[0].args[0], 'set transaction read only')

    def test_checked_again_under_a_lock_before_the_object_goes(self):
        db, cur = database(['a', 'b'], [None, ('key', True, 'post_image'), (1,)])
        remove, deleted = MagicMock(), {}
        self.assertEqual(process(db, EVERY, remove, deleted=deleted), 0)
        remove.assert_called_once_with('key')
        self.assertEqual(deleted, {'post_image': 1})
        self.assertIn('for update skip locked', production.LOCK)
        self.assertIn(production.DUE, production.LOCK)
        self.assertIn(production.DUE, production.LIST)

    def test_a_wrong_key_is_left_alone_counted_and_does_not_stop_the_next(self):
        db, cur = database(['a', 'b'], [('someone/else', False, 'post_image'), ('key', True, 'pause_photo'), (1,)])
        remove = MagicMock()
        self.assertEqual(process(db, EVERY, remove), 1)
        remove.assert_called_once_with('key')

    def test_storage_says_no_and_the_row_stays(self):
        db, cur = database(['a', 'b'], [('key', True, 'post_image')])
        with self.assertRaises(Stopped):
            process(db, EVERY, MagicMock(side_effect=Stopped('no')))
        self.assertFalse(any('delete_expired_files' in c.args[0] for c in cur.execute.call_args_list))

    def test_storage_answers(self):
        for status, gone in (('204', True), ('200', True), ('404', True), ('403', False), ('500', False), ('000', False)):
            with patch.object(production, 'r2', return_value=status) as asked:
                if gone:
                    remover('bucket')('a/b/c')
                else:
                    with self.assertRaises(Stopped) as stopped:
                        remover('bucket')('a/b/c')
                    self.assertNotIn('a/b/c', str(stopped.exception))
                asked.assert_called_once_with('DELETE', 'bucket/a/b/c')

    def test_a_failed_connection_never_shows_the_key(self):
        env = {'R2_ACCOUNT_ID': 'a' * 32, 'R2_ACCESS_KEY_ID': 'k', 'R2_SECRET_ACCESS_KEY': 'sample', 'PATH': '/usr/bin:/bin'}
        with patch.dict('os.environ', env, clear=True), patch.object(production.subprocess, 'run') as run:
            run.return_value.stdout = '000'
            self.assertEqual(r2('DELETE', 'x'), '000')
            self.assertFalse(run.call_args.kwargs['check'])


if __name__ == '__main__':
    unittest.main()
