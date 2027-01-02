// PRAYERS-APART (Reviewer, #830 27 Dec c666 and 17:32): the words on the website, Terms and Welcome change on 1 January 2027
// (in Lagos). Before it, every page reads exactly as it did.
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderApp } from '../../test/renderApp';
import { Component as Terms } from '../public/Terms';
// SOLAH-WORDS: these are the words while a prayer left unticked makes the day missed (solahWords.test.tsx has the live ones).
vi.mock('../../lib/prayersApart', async (real) => ({ ...(await real<object>()), PRAYERS_COMPULSORY: true }));

vi.mock('../../lib/publicEvents', () => ({ useUpcoming: () => [] }));
const signedOut = { auth: { status: 'signed-out' as const, user: null } };
const at = (iso: string) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(iso) });
afterEach(() => { vi.useRealTimers(); });

const OLD = {
  '/about': 'Each member picks small daily actions and ticks them off around the five prayers. A day counts at 80% by 11pm.',
  '/how-it-works': /Tick them off around your prayers\. Aim for at least 80% by 11pm\./,
  '/rules': /A day counts when you tick off at least 80% of that day’s actions by 11pm\./,
} as const;
const NEW = {
  '/about': /A day counts when all five prayers are ticked and at least 80% of your own actions by 11pm\./,
  '/how-it-works': /Your five prayers come first: tick each one after you pray it\..*Sisters who aren’t praying are covered: they turn on Excused days, and only they can see it\./,
  '/rules': /A day counts when you tick all five daily prayers that are due and at least 80% of your own actions by 11pm\./,
} as const;
type Path = keyof typeof OLD;
const text = () => document.body.textContent!.replace(/\s+/g, ' ');

describe('PRAYERS-APART: the website', () => {
  for (const path of Object.keys(OLD) as Path[]) {
    it(`${path}: as before on 31 December, even late at night; the new words from 1 January in Lagos`, async () => {
      for (const [now, words, gone] of [
        ['2026-12-27T12:00:00Z', OLD[path], NEW[path]],
        ['2026-12-31T22:59:00Z', OLD[path], NEW[path]],
        ['2026-12-31T23:00:00Z', NEW[path], OLD[path]],
        ['2027-03-01T12:00:00Z', NEW[path], OLD[path]],
      ] as const) {
        at(now);
        const view = renderApp(path, signedOut);
        await screen.findAllByRole('heading', { level: 1 });
        expect(text(), now).toMatch(words);
        expect(text()).not.toMatch(gone);
        view.unmount();
        vi.useRealTimers();
      }
    });
  }

  it('Our rules: from the date, a prayer left unticked misses the day, the prayers aren’t part of the 80%, and excused days are covered', async () => {
    at('2027-01-02T12:00:00Z');
    renderApp('/rules', signedOut);
    await screen.findAllByRole('heading', { level: 1 });
    expect(text()).toMatch(/The prayers aren’t part of the 80%: they stand on their own\./);
    expect(text()).toMatch(/Leave a prayer or a MUST unticked and the day is missed\./);
    expect(text()).toMatch(/Sisters who aren’t praying are covered: they turn on Excused days, and only they can see it\./);
  });
});

describe('PRAYERS-APART: Terms', () => {
  it('as before until 1 January; from then, the prayers and own tasks, and the date it was updated', () => {
    at('2026-12-31T12:00:00Z');
    const before = render(<MemoryRouter><Terms /></MemoryRouter>);
    expect(screen.getByText('Last updated 31 December 2026.')).toBeTruthy();
    expect(document.body.textContent).toMatch(/complete your group's daily standard \(80% for WMT\) of that day's tasks/);
    before.unmount();
    vi.useRealTimers();
    at('2027-01-01T08:00:00Z');
    render(<MemoryRouter><Terms /></MemoryRouter>);
    const all = document.body.textContent!.replace(/\s+/g, ' ');
    expect(screen.getByText('Last updated 1 January 2027.')).toBeTruthy();
    expect(all).toMatch(/you have ticked all five daily prayers that are due that day and completed your group's daily standard \(80% for WMT\) of your own tasks\./);
    expect(all).toMatch(/Leaving a due prayer unticked, or missing a task you marked as MUST, makes it a missed day\./);
    expect(all).not.toMatch(/of that day's tasks by its closing time/);
  });
});

// Reviewer, #830 28 Dec 05:40 (2b): reached from Welcome's rulebook by way of Terms, Our rules goes by the day the rules
// version is recorded for (?day, as private.covenant_version), and its link back to Terms keeps it.
describe('PRAYERS-APART: Our rules with ?day from Welcome', () => {
  it('a first day of the 31st reads the old words after midnight in Lagos; a first day of 1 January, the new ones before it', async () => {
    at('2026-12-31T23:30:00Z');
    const before = renderApp('/rules?day=2026-12-31', signedOut);
    await screen.findAllByRole('heading', { level: 1 });
    expect(text()).toMatch(OLD['/rules']);
    expect(screen.getByRole('link', { name: 'Read the membership terms' }).getAttribute('href')).toBe('/terms?day=2026-12-31');
    before.unmount();
    at('2026-12-30T12:00:00Z');
    const after = renderApp('/rules?day=2027-01-01', signedOut);
    await screen.findAllByRole('heading', { level: 1 });
    expect(text()).toMatch(NEW['/rules']);
    after.unmount();
  });
});
