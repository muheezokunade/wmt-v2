// PRIVACY-TRUTH (Reviewer, 22 Dec): Privacy and Terms say what the code does today. Each check reads the page and,
// where it can, the code or migration that makes it true, so a change to either side without the other fails here.
import { readdirSync, readFileSync } from 'node:fs';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { Component as Privacy } from './Privacy';
import { Component as Terms } from './Terms';

const textOf = (page: 'privacy' | 'terms') => {
  const { container, unmount } = render(<MemoryRouter>{page === 'privacy' ? <Privacy /> : <Terms />}</MemoryRouter>);
  const text = (container.textContent ?? '').replace(/\s+/g, ' ');
  unmount();
  return text;
};
const migrations = readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).sort();
const sql = (name: string) => readFileSync(`supabase/migrations/${migrations.find((f) => f.includes(name))}`, 'utf8');

describe('PRIVACY-TRUTH: Privacy', () => {
  const privacy = textOf('privacy');

  it('says other members can play missed-day reflection and buddy voice notes', () => {
    expect(privacy).toContain('can be played by every member of your group on Community › Voice notes');
    // The policy that makes it so: a note marked 'space' is readable by every member of its Space.
    expect(sql('voice_notes_space')).toMatch(/visibility = 'space' and kind in \('reflection_note', 'buddy_note'\) and private\.is_member\(space_id\)/);
  });

  it('says a rounded position, not only a city, can go to the prayer-times service', () => {
    expect(privacy).toContain('your position rounded on your phone to about 1 km (two decimal places), never your exact position');
    expect(privacy).not.toMatch(/only the city and calculation method are sent/);
    // What the app sends Aladhan: latitude and longitude to 2 decimals.
    expect(readFileSync('src/lib/prayer.ts', 'utf8')).toMatch(/latitude=\$\{place\.lat\.toFixed\(2\)\}&longitude=\$\{place\.lng\.toFixed\(2\)\}/);
  });

  it('says family sharing of your day can\'t be turned off (Muheez, 22 Dec)', () => {
    expect(privacy).toContain('there is no setting to turn it off');
  });

  it('says your record in a group is kept after you leave it, until you delete your account', () => {
    expect(privacy).toContain('When you leave a group, or your membership in it ends, your records there');
    expect(privacy).toContain('until you delete your account');
  });
});

describe('PRIVACY-TRUTH: Terms', () => {
  const terms = textOf('terms');

  it('mentions the 3, 6 and 12-month plans, paid at once, with no refund for leaving early', () => {
    expect(terms).toContain('you can choose a 3, 6 or 12-month plan instead of paying monthly');
    expect(terms).toContain("There's no refund for leaving early");
    expect(sql('plans01_long_plans')).toMatch(/interval_months in \(3, 6, 12\)/);
  });

  it('explains I slept off: once a calendar month, one missed day, no carry-over', () => {
    expect(terms).toContain('I slept off: once a calendar month you can reopen one missed day');
    expect(terms).toContain("doesn't carry over to the next month");
    expect(sql('d21_slept_off')).toMatch(/one voucher per member per calendar month/);
  });
});
