import { afterEach, describe, expect, it } from 'vitest';
import { forgetMovedHere, keepMovedHere, markMovedHere, movedHere } from './movedHere';

describe('MOVED-HERE: the mark from the main address', () => {
  afterEach(() => { window.sessionStorage.clear(); window.history.replaceState(null, '', '/'); });

  it('goes on what the main address sends on, but never on Join', () => {
    expect(markMovedHere('https://app.wemovetomorrow.com/signin')).toBe('https://app.wemovetomorrow.com/signin?wmt_moved=1');
    expect(markMovedHere('https://app.wemovetomorrow.com/today/item/1?a=b#c')).toBe('https://app.wemovetomorrow.com/today/item/1?a=b&wmt_moved=1#c');
    expect(markMovedHere('https://app.wemovetomorrow.com/join/2027?friend=K7MQ2RXA')).toBe('https://app.wemovetomorrow.com/join/2027?friend=K7MQ2RXA');
  });

  it('is kept for this tab and taken off the address, the rest of it as it was', () => {
    window.history.replaceState({ idx: 0 }, '', '/today/item/1?a=b&wmt_moved=1#c');
    keepMovedHere();
    expect(window.location.pathname + window.location.search + window.location.hash).toBe('/today/item/1?a=b#c');
    expect(movedHere()).toBe(true);
    forgetMovedHere();
    expect(movedHere()).toBe(false);
  });

  it('is nothing when app. is opened by itself', () => {
    window.history.replaceState(null, '', '/signin');
    keepMovedHere();
    expect(movedHere()).toBe(false);
    expect(window.location.pathname + window.location.search).toBe('/signin');
  });
});

it('MOVED-HERE leaves the sample pages\' own ?moved alone (/dev/today?moved is a moved member\'s Today)', () => {
  window.history.replaceState(null, '', '/dev/today?moved');
  keepMovedHere();
  expect(window.location.pathname + window.location.search).toBe('/dev/today?moved');
  expect(movedHere()).toBe(false);
  window.history.replaceState(null, '', '/');
});
