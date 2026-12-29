import { describe, expect, it } from 'vitest';
import { needsYou, type AdminWho } from '../../lib/adminPages';
import { blockedCount, type AdminMember } from '../../lib/adminMembers';
import { memberStanding, type PaymentMember } from '../../lib/adminPayments';
import { missedHeading } from './missedWords';

// ADMIN-WORDS (Reviewer, #830 29 Dec 17:52): one number for the members who can't tick, a day with nothing ticked said as
// such, and "Free days not started" before a newcomer's first tick. Made-up members only.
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

describe('ADMIN-WORDS: a day with nothing ticked', () => {
  it('says so, with no score', () => {
    expect(missedHeading('2027-01-01', 0, 'under')).toBe('Missed Fri 1 Jan: nothing was ticked');
  });
  it('any other day reads as before', () => {
    expect(missedHeading('2027-01-01', 33, 'under')).toBe('Missed Fri 1 Jan (scored 33%): not enough was done');
    expect(missedHeading('2027-01-01', null, 'compulsory')).toBe('Missed Fri 1 Jan: a compulsory action was left undone');
    expect(missedHeading('2027-01-01', 0, 'overdue')).toBe('Missed Fri 1 Jan (scored 0%): something was overdue');
    expect(missedHeading('2027-01-01', 50, null)).toBe('Missed Fri 1 Jan (scored 50%)');
  });
});

describe('ADMIN-WORDS: before the first tick', () => {
  const p = (subscription: string | null): PaymentMember => ({ id: 'm', name: 'Made-up', membership: 'active', subscription, paid_until: null, next_payment: null });
  const date = (iso: string) => iso;
  it('in a group with a paid plan, no plan yet means the free days haven’t started', () => {
    expect(memberStanding(p(null), date, Date.now(), undefined, true).word).toBe('Free days not started');
  });
  it('in a group with no paid plan, and for a plan that ended, it stays "No paid plan"', () => {
    expect(memberStanding(p(null), date).word).toBe('No paid plan');
    expect(memberStanding(p('ended'), date, Date.now(), undefined, true).word).toBe('No paid plan');
  });
});
