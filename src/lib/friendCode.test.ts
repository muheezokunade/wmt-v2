// INVITE-1: the friend's code she arrived with is kept across sign-in, for 30 days, and only if it's a code.
import { afterEach, describe, expect, it } from 'vitest';
import { clearFriendCode, keepFriendCode, normalizeFriendCode, readFriendCode } from './friendCode';

afterEach(() => window.localStorage.clear());

describe('INVITE-1: keeping the friend\'s code', () => {
  it('INVITE-1: keeps ?friend=CODE in capitals and reads it back after a redirect', () => {
    expect(keepFriendCode('?friend=k7mq2rxa&utm=x', 1_000)).toBe('K7MQ2RXA');
    expect(readFriendCode(2_000)).toBe('K7MQ2RXA');
  });

  it('INVITE-1: ignores anything that isn\'t a code, and lookalike letters', () => {
    expect(keepFriendCode('?friend=hello')).toBeNull();
    expect(normalizeFriendCode('K7MQ2RX0')).toBeNull(); // 0 isn't in the alphabet
    expect(normalizeFriendCode('K7MQ2RXI')).toBeNull(); // nor I
    expect(readFriendCode()).toBeNull();
  });

  it('INVITE-1: forgets the code after 30 days, or once it has been used', () => {
    keepFriendCode('?friend=K7MQ2RXA', 0);
    expect(readFriendCode(31 * 24 * 60 * 60 * 1000)).toBeNull();
    keepFriendCode('?friend=K7MQ2RXA', 0);
    clearFriendCode();
    expect(readFriendCode(1)).toBeNull();
  });
});
