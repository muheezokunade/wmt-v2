import { afterEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dayKey } from './dayKey';
import { laterFirstDay } from './firstDay';
import { newGoalMonth, startingGoalMonths } from './goals';
import { coachMonth } from './coachPlan';
import { pauseMovesFee } from './pauseRequests';
import { todayIn } from './seasons';

const real = Intl.DateTimeFormat;
/** A phone that writes 'en-CA' dates "12/28/2026", in its own calendar and digits unless told which (Sentry WMT-V2-APP-F). */
function otherPhone() {
  vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function other(locale?: string, options?: Intl.DateTimeFormatOptions) {
    return new real(locale === 'en-CA' ? 'en-US' : `${locale ?? 'en-GB'}-u-ca-islamic-umalqura-nu-arab`, options);
  } as never);
}

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('DAY-KEY: the date is the same on every phone', () => {
  it('is year first, in the zone asked for', () => {
    const at = new Date('2026-12-28T23:30:00Z');
    expect(dayKey(at, 'Africa/Lagos')).toBe('2026-12-29');
    expect(dayKey(at, 'America/Los_Angeles')).toBe('2026-12-28');
    expect(dayKey(Date.parse('2027-01-05T09:00:00Z'), 'UTC')).toBe('2027-01-05');
  });

  it('and on a phone that writes dates another way: Welcome, new goals and the coach get the right day', () => {
    vi.useFakeTimers({ now: new Date('2026-12-28T18:01:22Z') });
    otherPhone();
    expect(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date())).toBe('12/28/2026'); // the fault
    expect(dayKey(new Date(), 'Africa/Lagos')).toBe('2026-12-28');
    expect(laterFirstDay('2027-01-01', dayKey(new Date(), 'Africa/Lagos'))).not.toBeNull();
    expect(newGoalMonth('Africa/Lagos')).toBe('2026-12-01');
    expect(startingGoalMonths('Africa/Lagos')).toEqual(['2026-12-01']);
    expect(coachMonth('Africa/Lagos')).toBe('2027-01-01');
    // PAUSE-FEE: a pause made up to 31 December (Lagos) moves the fee date, one made from 1 January doesn't.
    expect(pauseMovesFee('2026-12-31T22:59:00Z')).toBe(true);
    expect(pauseMovesFee('2026-12-31T23:00:00Z')).toBe(false);
    expect(todayIn('Africa/Lagos')).toBe('2026-12-28');
  });

  it('a date that can’t be read never stops the page', () => {
    expect(laterFirstDay('2027-01-01', '12/28/2026')).toBeNull();
  });

  it('no page reads a date off how a locale writes it', () => {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) =>
      f.isDirectory() ? files(join(dir, f.name)) : /\.tsx?$/.test(f.name) && !/\.test\.tsx?$/.test(f.name) ? [join(dir, f.name)] : []);
    const wrong = files('src').filter((f) => /'(en|fr)-CA'|'sv(-SE)?'/.test(readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '').replace(/new Intl\.DateTimeFormat\('en-CA', \{[^}]*\}\)\.formatToParts/g, '')));
    expect(wrong).toEqual([]);
  });
});
