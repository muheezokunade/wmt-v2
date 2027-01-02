import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderApp } from '../../test/renderApp';
import { Component as Terms } from '../public/Terms';

// SOLAH-WORDS (Muheez, via the Reviewer, 2 January): a prayer left unticked no longer makes the day missed, so no public page
// may say that it does, or that all five are needed for the day to count.
const OLD = /all five|leave a prayer|leaving a due prayer|all its due prayers/i;
const text = () => document.body.textContent!.replace(/\s+/g, ' ');
const now = () => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-03T08:00:00Z') });
afterEach(() => { vi.useRealTimers(); });

describe('SOLAH-WORDS: the public pages', () => {
  it.each([
    ['/', /Tick off 80% of your tasks by 11pm\./], ['/about', /A day counts when you tick at least 80% of your own actions by 11pm\./], ['/how-it-works', /tick each one after you pray it/],
    ['/rules', /They aren’t part of the 80%, and leaving one unticked doesn’t make the day missed\./], ['/rules?day=2027-01-04', /A day counts when you tick at least 80% of your own actions/],
  ])('%s', async (path, words) => {
    now();
    renderApp(path, { auth: { status: 'signed-out', user: null } });
    await screen.findAllByRole('heading', { level: 1 });
    expect(text()).toMatch(words);
    expect(text()).not.toMatch(OLD);
  });
  it('Terms, with the date it changed', () => {
    now();
    render(<MemoryRouter><Terms /></MemoryRouter>);
    expect(text()).toMatch(/They aren't part of that standard, and leaving one unticked doesn't make the day missed\./);
    expect(text()).toMatch(/Missing a task you marked as MUST makes it a missed day\./);
    expect(text()).toContain('Last updated 2 January 2027.');
    expect(text()).not.toMatch(OLD);
  });
});
