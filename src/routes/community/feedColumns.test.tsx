import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FamilyStrip } from './FamilyStrip';
import { FeedColumns } from './FeedColumns';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const at = (wide: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: wide, addEventListener: () => {}, removeEventListener: () => {} }));
const people = ['Amina', 'Zainab', 'Maryam'].map((firstName, i) => ({ userId: `u${i}`, firstName, gender: null }));
const show = (standard?: number) => render(
  <MemoryRouter>
    <FeedColumns pinned={<a href="#news">Announcement</a>} feed={(pinned) => <><button>Rant</button>{pinned}<button>All</button></>}
      family={<FamilyStrip family={{ id: 'f', name: 'Ihsan', members: people, pairs: [] }} loading={false} user="u0" to="/community?tab=family" missed="u2" standard={standard}
        live={{ id: 'f', name: 'Ihsan', target: 80, week_pct: null, members: people.map((m, i) => ({ user_id: m.userId, first_name: m.firstName, me: i === 0, buddy: i === 2, pct: 90, quiet_days: 0 })) }} />} />
  </MemoryRouter>,
);
const order = () => [...document.querySelectorAll('a, button')].map((el) => el.textContent);

describe('COMMUNITY-LOOK: the feed on a laptop', () => {
  it('puts the family and the announcement after the feed, the way the eye goes, with everyone’s day in words', () => {
    at(true);
    show();
    const list = within(screen.getByRole('region', { name: 'Your family today' })).getAllByRole('listitem');
    expect(list.map((x) => x.textContent)).toEqual(['AMYou On track', 'MAMaryam Missed', 'ZAZainab On track']);
    expect(order()).toEqual(['Rant', 'All', 'Open family', 'AMYou On track', 'MAMaryam Missed', 'ZAZainab On track', 'Announcement']);
  });
  it('measures the list by the group’s own daily standard, as the count above it does', () => {
    at(true);
    show(95);
    expect(screen.getAllByRole('listitem').map((x) => x.textContent)).not.toContain('AMYou On track');
    expect(screen.getByRole('heading').textContent).toContain('0 of 3 on track');
  });
  it('keeps the family first and the announcement inside the feed everywhere else', () => {
    at(false);
    show();
    expect(screen.queryByRole('listitem')).toBeNull();
    expect(order()[0]).toBe('Open family');
    expect(order().slice(-3)).toEqual(['Rant', 'Announcement', 'All']);
  });
});
