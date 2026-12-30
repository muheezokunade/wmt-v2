// GOAL-SIM: the plain extension and what may be simulated or saved.
import { describe, expect, it } from 'vitest';
import { addable, outcome, shown, unitKind } from './general';
import { AMOUNT_TOP } from '../goals';
import { AMOUNT_MAX, savableAmount, simulable } from './simulable';

describe('GOAL-SIM general: units', () => {
  it('knows a free-text unit\'s kind, and adds only the same kind together', () => {
    expect(unitKind('Pages')).toBe('pages');
    expect(unitKind(' mins ')).toBe('minutes');
    expect(unitKind('₦')).toBe('money');
    expect(unitKind('push-ups')).toBe('count');
    expect(addable('page', 'pages')).toBe(true);
    expect(addable('pages', 'minutes')).toBe(false);
    expect(addable('push-ups', 'squats')).toBe(false);
    expect(addable('push-ups', 'Push-ups')).toBe(true);
  });
});

describe('GOAL-SIM general: what a total comes to', () => {
  it('1,095 pages is 4 books of 250 pages, in plain words; the member can change the length', () => {
    expect(outcome(1095, 'pages')).toEqual({ text: '4 books of 250 pages', assumes: null });
    expect(outcome(1095, 'pages', { bookPages: 300 })).toEqual({ text: '3 books of 300 pages', assumes: null });
    expect(outcome(250, 'pages')).toEqual({ text: '1 book of 250 pages', assumes: null });
    expect(outcome(120, 'pages')).toBeNull();
  });

  it('minutes become hours, rounded down; money and other units are left as they are', () => {
    expect(outcome(6240, 'minutes')).toEqual({ text: '104 hours', assumes: null });
    expect(outcome(119, 'mins')).toEqual({ text: '1 hour', assumes: null });
    expect(outcome(292_000, '₦')).toBeNull();
    expect(outcome(156, 'sessions')).toBeNull();
    expect(outcome(0, 'pages')).toBeNull();
  });

  it('numbers are shown rounded down: commas, a half kept, never more than the sum', () => {
    expect(shown(876)).toBe('876');
    expect(shown(875.9999999)).toBe('875.9');
    expect(shown(182.5)).toBe('182.5');
    expect(shown(292000)).toBe('292,000');
    expect(shown(0)).toBe('0');
    expect(shown(Number.NaN)).toBe('0');
  });
});

describe('GOAL-SIM: what may be simulated, and saved back', () => {
  it('a built-in prayer is never simulated; nor a title the prayer rule accepts', () => {
    expect(simulable({ title: 'Fajr', builtin: 'fajr' })).toBe(false);
    expect(simulable({ title: 'Read 3 pages' })).toBe(true);
    expect(simulable({ title: 'Pray Isha' }, (t) => /^pray isha$/i.test(t))).toBe(false);
  });

  it('a half, or more than 1,000,000, is saved as the nearest whole amount, and says it changed', () => {
    expect(savableAmount(3)).toEqual({ amount: 3, exact: true });
    expect(savableAmount(0.5)).toEqual({ amount: 1, exact: false });
    expect(savableAmount(2.5)).toEqual({ amount: 3, exact: false });
    expect(savableAmount(5000)).toEqual({ amount: 5000, exact: true });
    expect(savableAmount(5_000_000)).toEqual({ amount: AMOUNT_TOP, exact: false });
    expect(AMOUNT_MAX).toBe(AMOUNT_TOP);
    expect(savableAmount(Number.NaN)).toEqual({ amount: 1, exact: false });
  });
});

describe('GOAL-SIM: one engine, the core knowing no subject', () => {
  it('the core and the plain extension import nothing about the Qur\'an', async () => {
    const { readFileSync } = await import('node:fs');
    for (const f of ['core.ts', 'general.ts', 'simulable.ts']) {
      const text = readFileSync(`src/lib/simulator/${f}`, 'utf8');
      expect(text, f).not.toMatch(/from '[^']*quran[^']*'/i);
    }
  });
});

describe('GOAL-SIM: "Apply to my goal"', () => {
  it('a new action saves; changing a running one mid-month is a request to an admin', async () => {
    const { applyLeadsTo } = await import('./simulable');
    expect(applyLeadsTo({ existingAction: false, canChangeGoal: false })).toBe('save');
    expect(applyLeadsTo({ existingAction: true, canChangeGoal: true })).toBe('save');
    expect(applyLeadsTo({ existingAction: true, canChangeGoal: false })).toBe('request');
  });
});
