// PRIVACY-TRUTH (#756, Reviewer 22 Dec; on Sunday's set, 23 Dec): Privacy and Terms say what the code does today. Each
// check reads the page and, where it can, the code or migration that makes it true, so a change to either side without
// the other fails here.
import { readdirSync, readFileSync } from 'node:fs';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { prayersApartFor } from '../../lib/prayersApart';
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

  it('says voice notes sent on WhatsApp are heard by that WhatsApp group and stay there (Reviewer, 22 Dec)', () => {
    expect(privacy).toContain('everyone in that WhatsApp group can hear them');
    expect(privacy).toContain("leaving WMT or deleting your account doesn't remove them from WhatsApp");
    // The group's own setting for it.
    expect(sql('owner_settings_rest')).toContain('miss_notes_whatsapp');
  });

  it('says a rounded position, not only a city, can go to the prayer-times service', () => {
    expect(privacy).toContain('your position rounded on your phone to about 1 km (two decimal places), never your exact position');
    expect(privacy).not.toMatch(/only the city and calculation method are sent/);
    // What the app sends Aladhan: latitude and longitude to 2 decimals.
    expect(readFileSync('src/lib/prayer.ts', 'utf8')).toMatch(/latitude=\$\{place\.lat\.toFixed\(2\)\}&longitude=\$\{place\.lng\.toFixed\(2\)\}/);
  });

  it("says family sharing of your day can't be turned off (Muheez, 22 Dec)", () => {
    expect(privacy).toContain('there is no setting to turn it off');
  });

  it('keeps what Cancel already says about records after leaving, once', () => {
    expect(privacy).toContain('If you cancel your membership or leave a group, we keep what you did there');
    expect(privacy).not.toContain('When you leave a group, or your membership in it ends');
  });
});

describe('PRIVACY-TRUTH: Terms', () => {
  const terms = textOf('terms');

  it('mentions the 3, 6 and 12-month plans, paid at once', () => {
    expect(terms).toContain('you can choose a 3, 6 or 12-month plan instead of paying monthly');
    expect(sql('plans01_long_plans')).toMatch(/interval_months in \(3, 6, 12\)/);
  });

  it('explains I slept off: once a calendar month, above 80% clears, exactly 80% still owes (Reviewer, 22 Dec)', () => {
    expect(terms).toContain('I slept off: once a calendar month you can reopen one missed day');
    // PRAYERS-APART: from its start date the page says what "above 80%" means then (Terms.tsx, `apart`).
    const above = prayersApartFor('') ? ' (all its due prayers ticked, and above 80% of your own tasks)' : '';
    expect(terms).toContain(`If you get the day above 80%${above}, anything still owed for it is cleared`);
    expect(terms).toContain("At exactly 80% the day counts as met, but what's owed for it is still owed");
    expect(terms).not.toMatch(/reaches 80%/);
    expect(terms).toContain("doesn't carry over to the next month");
    expect(sql('d21_slept_off')).toMatch(/one voucher per member per calendar month/);
    // D-21b: at the standard exactly, the items stay owed.
    expect(sql('d21b_slept_off_above_80')).toMatch(/At the standard exactly, it still counts as met but its items stay owed/);
  });
});

describe('PAUSE-FEE: Terms', () => {
  it('says from when a new pause leaves the fee date alone, the same day as the database', () => {
    expect(textOf('terms')).toContain("From 1 January 2027, a new pause doesn't move your fee date: your membership fee is still due while you're paused. In your first 10 days, if you haven't paid yet, a full pause moves the end of those days.");
    expect(sql('pause_keeps_fee_date')).toContain("select date '2027-01-01'");
  });
});
