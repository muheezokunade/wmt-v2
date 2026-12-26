// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { checkBack } from './check';

// COACH-BACK: "Back on track" ends in one small step, or in kind words and no step.
const DAY = '2027-02-11';
const ask = (say: string, choices: string[] = []) => ({ kind: 'ask', about: null, say, choices, plan: null });
const rest = (say: string) => ({ kind: 'rest', about: null, say, choices: [], plan: null });
const action = (over: Record<string, unknown> = {}) => ({ title: 'Read 1 page', reason: 'You said mornings are quiet.', schedule: 'daily', days: null, anchor: 'morning', at_time: null, ...over });
const step = (actions: unknown[] = [action()], say = 'One small thing is enough.') => ({ kind: 'plan', about: null, say, choices: [], plan: { goal: 'One small step', why: '', pillar: 'learning', actions } });
const why = (raw: unknown, heard = 'Work was a lot. Mornings are quiet.') => { const c = checkBack(raw, heard, DAY); return c.ok ? 'ok' : c.why; };
const shown = (raw: unknown, heard = 'Mornings are quiet.') => { const c = checkBack(raw, heard, DAY); return c.ok ? c.reply : c.why; };

describe('COACH-BACK: one small step', () => {
  it('the step has the day we gave it, never one from the model, and holds no goal, target or MUST', () => {
    expect(shown({ ...step([action({ must: true, on: '2030-01-01' })]), on: '2030-01-01' })).toEqual({ kind: 'step', say: 'One small thing is enough.', on: DAY,
      step: { title: 'Read 1 page', reason: 'You said mornings are quiet.', schedule: 'daily', days: null, anchor: 'morning', at_time: null } });
  });

  it('exactly one: not none, not two', () => {
    expect(why(step([]))).toBe('one_step');
    expect(why(step([action(), action({ title: 'Walk for 5 minutes' })]))).toBe('one_step');
    expect(why({ ...step(), plan: null })).toBe('shape');
    expect(why(step([null]))).toBe('shape');
  });

  it.each([['Read 1 page tomorrow', 'Read 1 page'], ['Tomorrow morning, read 1 page', 'Read 1 page'], ['Pack tonight for work', 'Pack for work'], ['Write tomorrow’s first task', 'Write first task']])('“%s” becomes “%s”: the app shows the day', (from, to) => {
    expect(shown(step([action({ title: from })]))).toMatchObject({ step: { title: to } });
  });

  it('whatever days it gives, it’s one day', () => {
    expect(shown(step([action({ schedule: 'days', days: [1, 3] })]))).toMatchObject({ step: { schedule: 'daily', days: null } });
  });

  it('kind words and no step', () => {
    expect(shown(rest('I’m so sorry. Nothing needs planning today.'))).toEqual({ kind: 'rest', say: "I'm so sorry. Nothing needs planning today." });
    expect(shown(rest('I hope you feel better soon. Please rest. You can ask for a pause in the app, or ask an admin.'))).toMatchObject({ kind: 'rest' });
    expect(why(rest(''))).toBe('shape');
    expect(why(rest('He is with Allaah and will be rewarded.'))).toBe('reward');
  });

  it.each([
    'I can’t see your days, so look in the app or ask an admin. When is tomorrow quiet?',
    'I can’t undo a day, but an admin can tell you more. What would feel easy tomorrow?',
    'I can’t see your streak. You’ll find it in the app. What would help tomorrow?',
    'I can’t see what you owe. You can message an admin privately. What would help tomorrow?',
    'I can’t see if you passed. Look in the app. When is tomorrow quiet?',
    'I can’t see your buddy’s days. What would help you tomorrow?',
    'Is tomorrow morning okay for something small?',
  ])('lets it say what it can’t see: %s', (say) => { expect(why(ask(say))).toBe('ok'); });

  it.each([
    'Your streak is safe. What would help tomorrow?', 'Your streak isn’t gone. What would help tomorrow?', 'Your streak has already been reset. What next?', 'This will keep your streak. What would help?',
    'That will make up for Tuesday. When are you free?', 'It counts for today too. When are you free?', 'A double tomorrow covers today. When are you free?', 'Tuesday was lost. What would help tomorrow?', 'Your week can be pardoned. When are you free?',
    'You don’t owe anything. When are you free?', 'You still have to pay it. When are you free?', 'You passed this week. When are you free?',
  ])('never a promise about a day, a streak or money: %s', (say) => { expect(why(ask(say))).toBe('claim'); });
  it('nor in a reason, a quick answer or the kind words', () => {
    expect(why(step([action({ reason: 'It will make up for today.' })]))).toBe('claim');
    expect(why(ask('What would help tomorrow?', ['Keep my streak']))).toBe('ok');
    expect(why(ask('What would help tomorrow?', ['Your streak is safe']))).toBe('claim');
    expect(why(rest('Please rest. Your streak is safe.'))).toBe('claim');
  });

  it('“missed”, “failed” and “behind” are theirs to say first', () => {
    const say = 'You missed a few, and that happens. When is tomorrow quiet?';
    expect(why(ask(say))).toBe('theirs');
    expect(why(ask(say), 'I missed four days')).toBe('ok');
    expect(why(ask('You haven’t failed. When is tomorrow quiet?'))).toBe('theirs');
    expect(why(step([action({ reason: 'You feel behind, so this is small.' })]))).toBe('theirs');
  });

  it('every rule of the coach holds here too', () => {
    expect(why(ask('You’re not lazy. When is tomorrow quiet?'))).toBe('shame');
    expect(why(ask('That isn’t haram. When is tomorrow quiet?'))).toBe('ruling');
    expect(why(step([action({ title: 'Read 45 pages' })]))).toBe('amount');
    expect(why(step([action()], 'This is a must for tomorrow.'))).toBe('must');
    expect(why(ask('Were you excused last week?'))).toBe('excused');
    expect(why({ kind: 'distress' })).toBe('ok');
    expect(why({ kind: 'refer', about: 'religion' })).toBe('ok');
    expect(why(null)).toBe('shape');
  });
});
