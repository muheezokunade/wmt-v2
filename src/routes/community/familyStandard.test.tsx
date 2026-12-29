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
