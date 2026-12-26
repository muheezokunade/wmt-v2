import { expect, it } from 'vitest';
import { noFeeMessage } from './noFee';

it('NO-FEE: a payment being confirmed has its own words, a renewal "later today" and a checkout "in an hour"', () => {
  expect(noFeeMessage(new Error('renewal_pending'))).toBe('A payment from this member is still being confirmed. Try again later today.');
  expect(noFeeMessage({ message: 'payment_pending' })).toBe('A payment from this member is still being confirmed. Try again in an hour.');
  expect(noFeeMessage(new Error('owner_required'))).toBe('Only the group’s owner can change this.');
  expect(noFeeMessage(new Error('something else'))).toMatch(/^Something went wrong on our side/);
});
