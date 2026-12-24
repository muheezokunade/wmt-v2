import { describe, expect, it } from 'vitest';
import { blockedNotice, overdueCard, type OverdueItem } from './overdue';

// OVERDUE-UX (#27, 19 Dec): the card and the notice name what is blocking ticking, and the one way back.
const item = (over: Partial<OverdueItem> = {}): OverdueItem => ({
  id: 'i1', kind: 'reflection_note', day: '2026-12-17', due_at: '2026-12-18T08:00:00Z', status: 'open',
  submitted_via: null, note: null, amount_kobo: null, member_first_name: null, after_trial: null, ...over,
});
const fee = (over: Partial<OverdueItem> = {}) => item({ id: 's1', kind: 'membership_fee', day: '2026-12-15', due_at: '2026-12-15T09:00:00Z', amount_kobo: 500000, after_trial: false, ...over });
const tz = 'Africa/Lagos';

describe('OVERDUE-UX: the card names the item and its due time', () => {
  it('my voice note', () => {
    expect(overdueCard([item()], tz, true)).toEqual({
      text: "Your voice note for Thu 17 Dec, due 9:00am Fri 18 Dec. Ticking is paused until it's done.",
      action: { label: 'Record voice note', to: '/today/item/i1' },
    });
  });

  it('a note to my buddy names whose day it was', () => {
    expect(overdueCard([item({ kind: 'buddy_note', member_first_name: 'Halimah' })], tz, true)?.text)
      .toBe("Your voice note to Halimah for Thu 17 Dec, due 9:00am Fri 18 Dec. Ticking is paused until it's done.");
  });

  it('a donation: one Donate button', () => {
    expect(overdueCard([item({ kind: 'donation', amount_kobo: 50000 })], tz, true)).toEqual({
      text: "Your donation proof for Thu 17 Dec, due 9:00am Fri 18 Dec. Ticking is paused until it's done.",
      action: { label: 'Donate', to: '/today/item/i1' },
    });
  });

  it('sent on WhatsApp: waiting for an admin, said plainly', () => {
    expect(overdueCard([item({ status: 'submitted', submitted_via: 'whatsapp' })], tz, true)?.text)
      .toBe('Your voice note for Thu 17 Dec is waiting for an admin to check it on WhatsApp. You can tick again once they confirm it.');
  });

  it('asked to send it again: the admin’s words', () => {
    expect(overdueCard([item({ note: 'It cut off.' })], tz, true)).toEqual({
      text: 'Your voice note for Thu 17 Dec, due 9:00am Fri 18 Dec: an admin asked you to send it again: It cut off.',
      action: { label: 'Record again', to: '/today/item/i1' },
    });
  });

  it('more than one: the first, and how many more', () => {
    expect(overdueCard([item(), item({ id: 'i2', kind: 'donation' })], tz, true)?.text).toMatch(/\(and 1 more\)$/);
  });

  it('the fee past its grace: Renew membership, or Pay membership after a trial', () => {
    expect(overdueCard([fee()], tz, true)).toEqual({
      text: "Membership fee: your grace ended on Tue 15 Dec. Ticking is paused until it's renewed.",
      action: { label: 'Renew membership', to: '/you/membership' },
    });
    expect(overdueCard([fee({ after_trial: true })], tz, true)?.action).toEqual({ label: 'Pay membership', to: '/you/membership' });
  });

  it('the fee while payments are switched off: says so, and no button that does nothing', () => {
    const card = overdueCard([fee()], tz, false);
    expect(card?.action).toBeNull();
    expect(card?.text).toBe("Membership fee: your grace ended on Tue 15 Dec. Ticking is paused, and payments aren't switched on in the app yet, so it can't be paid here. Ask your group's admin.");
  });

  it('nothing overdue: no card', () => {
    expect(overdueCard([], tz, true)).toBeNull();
  });
});

describe('OVERDUE-UX: the notice after a refused tick names the item', () => {
  it('names it', () => {
    expect(blockedNotice([item()])).toBe("A tick wasn't saved: your voice note for Thu 17 Dec is overdue. Ticking is paused until it's done.");
    expect(blockedNotice([fee()])).toBe("A tick wasn't saved: ticking is paused until your membership fee is renewed.");
    expect(blockedNotice([fee({ after_trial: true })])).toBe("A tick wasn't saved: ticking is paused until your membership fee is paid.");
    expect(blockedNotice([item({ status: 'submitted', submitted_via: 'whatsapp' })])).toBe("A tick wasn't saved: your voice note for Thu 17 Dec is waiting for an admin's check.");
  });

  it('if it can’t be read, still says why', () => {
    expect(blockedNotice([])).toBe("A tick wasn't saved: ticking is paused until your overdue item is done (or your membership is renewed).");
  });
});
