import { describe, expect, it } from 'vitest';
import { needsYou, type AdminWho } from '../../lib/adminPages';
import { blockedCount, type AdminMember } from '../../lib/adminMembers';
import { missedHeading } from './missedWords';

// ADMIN-WORDS (Reviewer, #830 29 Dec 17:52 and 18:34): one number for the members who can't tick, and a day with none of the
// member's own actions ticked said as such. Made-up members only.
const ADMIN: AdminWho = { admin: true, owner: false, moderator: false, ownerSettings: false, platform: false, shop: false, wmt: false };
const counts = { reports: 0, missed: 0, extensions: null, pauses: 0, changes: 0, problems: 0, shop: null };
const member = (status: AdminMember['status']) => ({ status } as AdminMember);

describe('ADMIN-WORDS: who can’t tick', () => {
  it('counts exactly the Members screen’s "Blocked"', () => {
    expect(blockedCount([member('blocked'), member('on_track'), member('blocked'), member('at_risk'), member('inactive')])).toBe(2);
  });
  it('Admin home: the line comes first, opens Members on Blocked, and carries that number', () => {
    expect(needsYou(counts, ADMIN, 0, 26).rows[0]).toEqual({ to: '/admin/members?show=blocked', label: 'Members who can’t tick', count: 26 });
  });
  it('nobody blocked: 0, which Admin home doesn’t show (it shows rows above 0), and nothing is said to be missing', () => {
    const { rows, complete } = needsYou(counts, ADMIN, 0, 0);
    expect(rows.find((r) => r.to === '/admin/members?show=blocked')?.count).toBe(0);
    expect(complete).toBe(true);
  });
  it('the members couldn’t be read: no line, and Needs you says it couldn’t check everything', () => {
    const { rows, complete } = needsYou(counts, ADMIN, 0, null);
    expect(rows.some((r) => r.to === '/admin/members?show=blocked')).toBe(false);
    expect(complete).toBe(false);
  });
  it('a caller that doesn’t give the number gets the rows as before', () => {
    expect(needsYou(counts, ADMIN).rows.some((r) => r.to === '/admin/members?show=blocked')).toBe(false);
  });
});

describe('ADMIN-WORDS: a day with none of her own actions ticked', () => {
  it('says so, with no score (her prayers may all have been ticked)', () => {
    expect(missedHeading('2027-01-01', 0, 'under')).toBe('Missed Fri 1 Jan: no actions were ticked');
  });
  it('any other day reads as before', () => {
    expect(missedHeading('2027-01-01', 33, 'under')).toBe('Missed Fri 1 Jan (scored 33%): not enough was done');
    expect(missedHeading('2027-01-01', null, 'compulsory')).toBe('Missed Fri 1 Jan: a compulsory action was left undone');
    expect(missedHeading('2027-01-01', 0, 'overdue')).toBe('Missed Fri 1 Jan (scored 0%): something was overdue');
    expect(missedHeading('2027-01-01', 50, null)).toBe('Missed Fri 1 Jan (scored 50%)');
  });
});
