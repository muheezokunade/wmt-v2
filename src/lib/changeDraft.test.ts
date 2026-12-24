import { afterEach, expect, it } from 'vitest';
import { changeDraftKey, keepChange, keptChange } from './changeDraft';
import { forgetGoalDrafts } from './goalDrafts';
import type { Action } from './goals';

afterEach(() => window.localStorage.clear());
const action: Action = { id: 't1', series_id: 's1', title: 'Read 2 pages', schedule: 'daily', days: null, anchor: 'after_fajr', at_time: null, must: true, amount: 1, target: null };

it('REQUEST-KEPT: signing out lets a kept request go, and only that member\'s', () => {
  const mine = changeDraftKey('u1', 'sp', 't1');
  const theirs = changeDraftKey('u2', 'sp', 't1');
  keepChange(mine, action, { kind: 'delete', draft: null, reason: 'A made-up reason.' });
  keepChange(theirs, action, { kind: 'delete', draft: null, reason: 'Another made-up reason.' });
  forgetGoalDrafts('u1');
  expect(keptChange(mine, action)).toBeNull();
  expect(keptChange(theirs, action)?.reason).toBe('Another made-up reason.');
});

it('REQUEST-KEPT: nothing typed is nothing kept, and storage that refuses changes nothing', () => {
  const key = changeDraftKey('u1', 'sp', 't1');
  keepChange(key, action, { kind: 'edit', draft: null, reason: '  ' });
  keepChange(key, action, { kind: 'delete', draft: null, reason: '' });
  expect(window.localStorage.getItem('wmt.goal-drafts.v1')).toBeNull();
  window.localStorage.setItem('wmt.goal-drafts.v1', '{not json');
  expect(keptChange(key, action)).toBeNull();
});
