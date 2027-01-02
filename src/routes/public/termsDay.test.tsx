// Reviewer, #830 28 Dec 05:40 (SIGN-UP-OVER-THE-RELEASE 2b): "Read the full rulebook" from Welcome opens Terms for the day
// private.covenant_version records (the member's own date + 1, passed as ?day). The public Terms, with no ?day, goes by Lagos
// as before. If this fails, check Welcome's rulebook link and covenant_version together.
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Component as Terms } from './Terms';
// SOLAH-WORDS: these are the words while a prayer left unticked makes the day missed (solahWords.test.tsx has the live ones).
vi.mock('../../lib/prayersApart', async (real) => ({ ...(await real<object>()), PRAYERS_COMPULSORY: true }));

const NEW = /you have ticked all five daily prayers that are due that day/;
const show = (at: string) => {
  const view = render(<MemoryRouter initialEntries={[at]}><Terms /></MemoryRouter>);
  const text = (view.container.textContent ?? '').replace(/\s+/g, ' ');
  return { view, text };
};

describe('PRAYERS-APART: Terms opened from Welcome goes by the day covenant_version records', () => {
  afterEach(() => vi.useRealTimers());

  it('at 11:30pm UTC on 31 December (already 1 January in Lagos), a first day of the 31st reads the old words', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T23:30:00Z') });
    const { text, view } = show('/terms?day=2026-12-31');
    expect(text).not.toMatch(NEW);
    expect(text).toContain("A day counts when you complete your group's daily standard");
    // Its links to Our rules keep the day, so both pages say the same.
    expect(screen.getAllByRole('link', { name: /our rules/i }).map((a) => a.getAttribute('href'))).toEqual(['/rules?day=2026-12-31', '/rules?day=2026-12-31']);
    view.unmount();
  });

  it('a first day of 1 January reads the new words, even while Lagos is still on the 30th', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T12:00:00Z') });
    const { text } = show('/terms?day=2027-01-01');
    expect(text).toMatch(NEW);
  });

  it('the public Terms, with no ?day, still goes by Lagos', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T23:30:00Z') });
    const { text, view } = show('/terms');
    expect(text).toMatch(NEW);
    expect(screen.getAllByRole('link', { name: /our rules/i }).map((a) => a.getAttribute('href'))).toEqual(['/rules', '/rules']);
    view.unmount();
  });
});
