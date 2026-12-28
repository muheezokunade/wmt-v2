import { describe, expect, it } from 'vitest';
import { apartDayIn, clock, findings, monthWords, spansApart } from './findings';
import { sampleProgress } from './sample';

describe('MY-PROGRESS findings, on the made-up month the approved drawing used', () => {
  const r = sampleProgress();
  const f = findings(r);
  it('gives the drawing’s numbers', () => {
    expect([f.on.length, f.c.length, f.perfect.length, f.miss.length, f.best, f.mean]).toEqual([24, 29, 13, 5, 7, 89]);
    expect([f.low?.n, f.top?.n]).toEqual(['Friday', 'Saturday']);
    expect([clock(f.good!), clock(f.hard!)]).toEqual(['1:45pm', '9:30pm']);
    expect(f.sal.map((s) => s.n)).toEqual([24, 28, 28, 29, 29]);
    expect(f.goals.map((g) => `${g.title} ${g.n}/${g.of}`)).toEqual([
      'Read 2 pages of Qur’an 26/29', 'No phone after 10pm 25/29', 'Walk 6,000 steps 23/29', '30 minutes of my course 15/19', 'Strength training 5/12',
    ]);
    expect(f.slip?.title).toBe('Strength training');
    expect(f.share).toBe(83);
  });
  it('names the months from the dates', () => {
    expect(monthWords(r)).toMatchObject({ month: 'January', year: 2027, prev: 'December', next: 'February', firstWd: 4, length: 31, joined: 'August' });
  });
  it('past midnight reads as the small hours', () => {
    expect(clock(24.5)).toBe('12:30am');
    expect(clock(0)).toBe('12am');
  });
});

describe('MY-PROGRESS: a missing time is never made up', () => {
  it('null times leave no gap, count or word: the same findings as without those acts’ times', () => {
    const r = sampleProgress();
    const blank = { ...r, days: r.days.map((d) => (d.d % 4 ? d : { ...d, acts: d.acts.map((a) => (a.prayer ? { ...a, at: null } : a)) })) };
    const a = findings(r), b = findings(blank);
    expect(b.sal).toEqual(a.sal);
    expect(b.goals).toEqual(a.goals);
    expect([b.on.length, b.miss.length, b.best, b.mean]).toEqual([a.on.length, a.miss.length, a.best, a.mean]);
    expect(b.good).not.toBeNaN();
  });
  it('a real midnight still counts', () => {
    const r = sampleProgress();
    const z = { ...r, days: r.days.map((d) => ({ ...d, acts: d.acts.map((a) => (a.done ? { ...a, at: 0 } : a)) })) };
    expect(findings(z).good).toBe(0);
  });
});

describe('MY-PROGRESS: too little behind a line leaves it out', () => {
  it('twelve days: no weekday is named, and no halfway time without three days', () => {
    const f = findings(sampleProgress('part'));
    expect(f.low).toBeNull();
    expect(f.rated.every((x) => x.days >= 3)).toBe(true);
  });
  it('a hard month is flagged so page 1 leads with the days that counted', () => {
    expect(findings(sampleProgress('hard')).heavy).toBe(true);
    expect(findings(sampleProgress()).heavy).toBe(false);
  });
});

describe('PRAYERS-APART: averages of a day’s % from the start date on (Reviewer, #830 28 Dec 00:59)', () => {
  it('a month the date falls inside: the weekday average and the mean take only days from it', () => {
    const r = { ...sampleProgress(), apart_from: '2027-01-15', prev_counted: null };
    const f = findings(r), all = findings(sampleProgress());
    const from = r.days.filter((d) => d.d >= 15 && d.pct != null);
    expect(f.mean).toBe(Math.round(from.reduce((s, d) => s + d.pct!, 0) / from.length));
    expect(f.week.reduce((s, w) => s + w.days, 0)).toBe(from.length);
    expect(all.week.reduce((s, w) => s + w.days, 0)).toBeGreaterThan(from.length);
    expect(apartDayIn(r)).toBe(15);
  });
  it('January starting on the date, or no date: every day, as before', () => {
    expect(apartDayIn({ ...sampleProgress(), apart_from: '2027-01-01' })).toBeNull();
    expect(findings({ ...sampleProgress(), apart_from: '2027-01-01' }).mean).toBe(findings(sampleProgress()).mean);
    expect(apartDayIn(sampleProgress())).toBeNull();
  });
  it('the history spans the date only with a month before it and one from it', () => {
    expect(spansApart(sampleProgress('month', true))).toBe(true);
    expect(spansApart({ ...sampleProgress('first', true) })).toBe(false);
    expect(spansApart(sampleProgress())).toBe(false);
  });
});
