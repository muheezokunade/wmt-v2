import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it } from 'vitest';
import type { Family } from '../../lib/families';
import type { FamilySpaceData } from '../../lib/familySpace';
import { FamilyStrip } from './FamilyStrip';

it('a group’s own daily standard decides who is on track, not a fixed 80%', () => {
  const family = { id: 'f', name: 'Ihsan', pairs: [], members: [{ userId: 'a', firstName: 'Amina' }, { userId: 'b', firstName: 'Bilal' }] } as unknown as Family;
  const live = { id: 'f', name: 'Ihsan', target: 80, week_pct: null, members: [{ user_id: 'a', pct: 72, quiet_days: 0 }, { user_id: 'b', pct: 60, quiet_days: 0 }] } as unknown as FamilySpaceData;
  const strip = (standard?: number) => <MemoryRouter><FamilyStrip family={family} live={live} loading={false} user="a" to="/x" standard={standard} /></MemoryRouter>;
  const view = render(strip());
  expect(screen.getByText('Ihsan family · 0 of 2 on track')).toBeTruthy();
  view.rerender(strip(70));
  expect(screen.getByText('Ihsan family · 1 of 2 on track')).toBeTruthy();
});

it('STRIP-DOT: from the start date, no dot after the name; the count on its own line, with a pause when read aloud', () => {
  const family = { id: 'f', name: 'Ihsan', pairs: [], members: [{ userId: 'a', firstName: 'Amina' }, { userId: 'b', firstName: 'Bilal' }] } as unknown as Family;
  const live = { id: 'f', name: 'Ihsan', target: 80, week_pct: null, members: [{ user_id: 'a', pct: 85, quiet_days: 0 }, { user_id: 'b', pct: 60, quiet_days: 0 }] } as unknown as FamilySpaceData;
  const strip = (apart: boolean) => <MemoryRouter><FamilyStrip family={family} live={live} loading={false} user="a" to="/x" standard={80} apart={apart} /></MemoryRouter>;
  const view = render(strip(true));
  const heading = screen.getByRole('heading', { level: 2 });
  expect(heading.textContent).not.toContain('·');
  expect(heading.textContent).toMatch(/^Ihsan family, 1 of 2 /);
  const count = [...heading.querySelectorAll('span')].find((x) => /of 2/.test(x.textContent ?? ''));
  expect(count?.className).toMatch(/count/);
  view.rerender(strip(false));
  expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Ihsan family · 1 of 2 on track');
});
