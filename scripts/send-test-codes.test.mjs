import { describe, expect, it } from 'vitest';
import { mask, providers, readAddresses } from './send-test-codes.mjs';

describe('F-12 delivery test helpers', () => {
  it('masks an address to its first letter and domain', () => {
    expect(mask('aisha.bello@gmail.com')).toBe('a•••@gmail.com');
  });

  it('reads one address a line, skipping comments and blanks, and refuses repeats and non-addresses', () => {
    expect(readAddresses('# friends\nA@x.com\n\nb@y.org\n').addresses).toEqual(['a@x.com', 'b@y.org']);
    expect(readAddresses('a@x.com\nA@X.COM\n').problems).toEqual(['Each address must appear once.']);
    expect(readAddresses('a@x.com\nnot-an-address\n').problems[0]).toMatch(/1 line\(s\) are not an email address: n•••$/);
  });

  it('counts addresses per provider, biggest first', () => {
    expect(providers(['a@gmail.com', 'b@outlook.com', 'c@gmail.com'])).toEqual([['gmail.com', 2], ['outlook.com', 1]]);
  });
});
