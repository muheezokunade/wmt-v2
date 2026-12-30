// GOAL-SIM 2: "Apply to my goal" changes the number in the action's name only when it's plainly the old amount.
import { describe, expect, it } from 'vitest';
import { renamed } from './renamed';

describe('GOAL-SIM 2: the name follows the amount', () => {
  it.each([
    ['Read 10 pages', 10, 15, 'Read 15 pages'],
    ['Read 2 pages of Qur’an', 2, 4, 'Read 4 pages of Qur’an'],
    ['10 pages before bed', 10, 5, '5 pages before bed'],
    ['Walk 20 minutes after Asr', 20, 30, 'Walk 30 minutes after Asr'],
    ['Walk 20mins', 20, 30, 'Walk 30mins'],
    ['Save ₦1,000 daily', 1000, 1500, 'Save ₦1,500 daily'],
    ['Save ₦1,000', 1000, 1500, 'Save ₦1,500'],
    ['Walk 8000 steps', 8000, 10000, 'Walk 10000 steps'],
    ['Walk 900 steps', 900, 1200, 'Walk 1,200 steps'],
    ['Read 10 pages at 21:30', 10, 15, 'Read 15 pages at 21:30'],
    ['Read 1 page', 1, 3, 'Read 3 pages'],
    ['Memorise 1 ayah', 1, 2, 'Memorise 2 ayat'],
    ['Read 2 pages', 2, 1, 'Read 1 page'],
  ])('%s, %d to %d', (title, was, now, then) => expect(renamed(title, was, now)).toBe(then));

  it.each([
    ['no number', 'Read before bed', 10, 15],
    ['another number', 'Read 8 pages', 10, 15],
    ['part of a bigger one', 'Read 100 pages', 10, 15],
    ['part of a decimal', 'Run 2.5 km', 2, 3],
    ['a surah', 'Read Surah 2 daily', 2, 4],
    ['a juz', 'Revise Juz 30 slowly', 30, 40],
    ['a page', 'Start from page 10 today', 10, 15],
    ['a time', 'Read at 10 every night', 10, 15],
    ['a time, am', 'Read 10 am slot', 10, 15],
    ['a clock', 'Read at 10:30 daily', 10, 15],
    ['a range', 'Read 10-15 pages', 10, 12],
    ['a range in words', 'Read 10 to 15 pages', 10, 12],
    ['the end of a range', 'Read 5 to 10 pages', 10, 12],
    ['a share', 'Get 8 of 10 right', 8, 9],
    ['a percent', 'Finish 10% of the book', 10, 15],
    ['on its own', 'Pushups 10', 10, 15],
    ['letters on it', 'Run the 5k route', 5, 6],
    ['short thousands', 'Save ₦5k weekly', 5, 6],
    ['twice', 'Read 5 pages, rest 5 minutes', 5, 10],
    ['one of a word we don’t know', 'Eat 1 fruit', 1, 2],
    ['the same amount', 'Read 10 pages', 10, 10],
  ])('left alone: %s', (_why, title, was, now) => expect(renamed(title, was, now)).toBe(title));

  it('never makes a name too long to save', () => {
    const long = `Walk 9 steps ${'x'.repeat(107)}`;
    expect(long).toHaveLength(120);
    expect(renamed(long, 9, 10_000)).toBe(long);
  });
});
