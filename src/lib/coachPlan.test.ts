import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { coachMonth, dayPart, dayWhen, daysOf, inDayOrder, planDraft, planNotes, recounted, targetOf, type CoachPlan } from './coachPlan';
import { AREAS } from './coachShape';
import { COACH_VERSION, DISTRESS_CONTACT } from './coachWords';
import type { Action } from './goals';
import { FOCUS } from './starterPlan';

const a = (over: Partial<CoachPlan['actions'][number]> = {}): CoachPlan['actions'][number] => ({ title: 'Read 2 pages', reason: 'r', schedule: 'daily', days: null, anchor: 'morning', at_time: null, ...over });
const plan = (actions = [a()]): CoachPlan => ({ goal: 'Read', why: '', pillar: 'learning', actions });
const dec = new Date(2026, 11, 26, 12);

describe('COACH: the plan reads down the day', () => {
  const at = (anchor: Action['anchor'], at_time: string | null = null) => ({ anchor, at_time });
  it('from before Fajr to after Isha, with any time last', () => {
    const day = [at('at_time', '03:30'), at('after_fajr'), at('at_time', '07:00'), at('morning'), at('after_zuhr'), at('after_asr'), at('after_maghrib'), at('evening'), at('after_isha'), at('at_time', '22:00'), at('any_time')];
    expect(inDayOrder([...day].reverse())).toEqual(day);
    expect(day.map(dayPart)).toEqual(['night', 'day', 'day', 'day', 'day', 'day', 'evening', 'evening', 'night', 'night', 'any']);
  });
  it('says when, then which days', () => {
    expect(dayWhen({ schedule: 'days', days: [3, 0], anchor: 'evening', at_time: null })).toBe('Evening · Sunday and Wednesday');
    expect(dayWhen({ schedule: 'days', days: [1, 3, 5], anchor: 'after_isha', at_time: null })).toBe('After Isha · Monday, Wednesday and Friday');
    expect(dayWhen({ schedule: 'daily', days: null, anchor: 'any_time', at_time: null })).toBe('Any time · every day');
    expect(dayWhen({ schedule: 'weekdays', days: null, anchor: 'at_time', at_time: '07:30' })).toMatch(/7:30.* · weekdays/);
  });
});

describe('COACH: the app counts, not the model', () => {
  afterEach(() => { vi.useRealTimers(); });
  it('plans the next month when fewer than seven days are left, by the member’s own clock', () => {
    // The whole clock is set, as in the app: a new goal's month is read from the real time.
    const on = (zone: string, at: string) => { vi.useFakeTimers({ now: new Date(at) }); return coachMonth(zone); };
    expect(on('Africa/Lagos', '2026-12-26T12:00:00Z')).toBe('2027-01-01');
    expect(on('Africa/Lagos', '2026-12-24T12:00:00Z')).toBe('2026-12-01');
    expect(on('Africa/Lagos', '2026-12-24T23:30:00Z')).toBe('2027-01-01');   // already the 25th in Lagos
    expect(on('America/Toronto', '2026-12-24T23:30:00Z')).toBe('2026-12-01');
  });
  it('counts every tick the actions can earn', () => {
    expect(daysOf({ schedule: 'daily', days: null }, '2027-01-01', dec)).toBe(31);
    expect(daysOf({ schedule: 'weekdays', days: null }, '2027-01-01', dec)).toBe(21);
    expect(daysOf({ schedule: 'days', days: [1, 4] }, '2027-01-01', dec)).toBe(8);
    expect(targetOf([{ ...a(), must: false, amount: 2 } as Action, { ...a({ schedule: 'weekdays' }), must: false } as Action], '2027-01-01', dec)).toBe(83);
  });
  it('never makes a MUST, whatever came, and never more than five actions', () => {
    const draft = planDraft(plan(Array.from({ length: 7 }, () => ({ ...a(), must: true }))), '2027-01-01', dec);
    expect(draft.actions).toHaveLength(5);
    expect(draft.actions.some((x) => x.must)).toBe(false);
  });
  it('leaves a target they typed alone', () => {
    const draft = planDraft(plan(), '2027-01-01', dec);
    expect(recounted({ ...draft, actions: [] }, dec).target_value).toBe(0);
    expect(recounted({ ...draft, ownTarget: true, target_value: 12, actions: [] }, dec).target_value).toBe(12);
  });
  it('says when they already have an action, or when it’s a lot', () => {
    const draft = planDraft(plan(), '2027-01-01', dec);
    expect(planNotes(draft, [' read 2 PAGES '])[0]).toContain('You already have');
    expect(planNotes(draft, [])).toEqual([]);
    expect(planNotes(draft, Array.from({ length: 10 }, (_, i) => `Action ${i}`))[0]).toContain('11 actions');
  });
});

describe('COACH: the words and the switch', () => {
  it('the areas are the ones the app shows', () => expect(AREAS).toEqual(FOCUS));
  it('the version agreed to is the one the database asks for', () => {
    expect(readFileSync('supabase/migrations/20270222893000_coach.sql', 'utf8')).toContain(`values ('${COACH_VERSION}')`);
  });
  it('the live coach never answers from a script, and there is somebody to contact', () => {
    expect(readFileSync('workers/coach/wrangler.toml', 'utf8').split('[env.production]')[1]!).not.toMatch(/pretend/);
    expect(DISTRESS_CONTACT.who.length).toBeGreaterThan(2);
    // No words go with it: not ours, and never theirs.
    expect(DISTRESS_CONTACT.whatsapp).toMatch(/^https:\/\/wa\.me\/\d{11,15}$/);
    expect(DISTRESS_CONTACT.call).toMatch(/^tel:\+\d{11,15}$/);
  });
});
