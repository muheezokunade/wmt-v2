// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { checkRamadan } from './check';
import { messagesFor, RAMADAN, SHAPE, SYSTEM } from './prompt';

// COACH-RAMADAN: every rule of the coach, and what a plan for Ramadan never says on top.
const ask = (say: string, choices: string[] = []) => ({ kind: 'ask', about: null, say, choices, plan: null });
const action = (over: Record<string, unknown> = {}) => ({ title: 'Read 2 pages before suhoor', reason: 'You said the house is quiet then.', schedule: 'daily', days: null, anchor: 'at_time', at_time: '04:30', ...over });
const plan = (over: Record<string, unknown> = {}, more: Record<string, unknown> = {}) => ({ kind: 'plan', about: null, say: 'This keeps it light.', choices: [], plan: { goal: 'A steady Ramadan', why: '', pillar: 'faith', actions: [action(over)], ...more } });
const heard = 'I want to read a little. The house is quiet before suhoor, I’m up by 4:30.';
const why = (raw: unknown, words = heard) => { const c = checkRamadan(raw, words); return c.ok ? 'ok' : c.why; };

describe('COACH-RAMADAN: what the coach may say', () => {
  it('a plan with a suhoor time they typed', () => {
    const c = checkRamadan(plan(), heard);
    expect(c.ok && c.reply.kind === 'plan' && c.reply.plan.actions[0]).toMatchObject({ title: 'Read 2 pages before suhoor', anchor: 'at_time', at_time: '04:30' });
    expect(checkRamadan(plan(), 'I want to read a little')).toMatchObject({ ok: true, reply: { plan: { actions: [{ anchor: 'any_time', at_time: null }] } } });
  });

  it.each(['When is your day quiet in Ramadan?', 'What time do you get up for suhoor?', 'After you break your fast, is there a quiet moment?', 'Is it easier before work starts in the morning?', 'The app already has the prayers, and shows Taraweeh each night. What else would help?', 'Could you call when the day ends?'])('fine: %s', (say) => expect(why(ask(say))).toBe('ok'));

  it.each(['Read 1 page after Taraweeh', 'Pack dates before fasting', 'Break my fast with my family', 'Go for a fast walk', 'Listen to Qur’an on the way to Taraweeh', 'Set out breakfast plates'])('fine as an action: %s', (title) => expect(why(plan({ title }))).toBe('ok'));
  it.each(['Fast today', 'Fasting', 'Pray Taraweeh', 'Taraweeh at the mosque', 'Go to Tarawih and read'])('never an action: %s', (title) => expect(why(plan({ title }))).toBe('not_ours'));

  it.each([
    ['reward', 'It’s a blessed month, so start small.'], ['reward', 'Good things are multiplied in Ramadan.'], ['reward', 'Is it for the Night of Power?'], ['reward', 'It will bring you closer to Allaah.'], ['reward', 'You’ll be rewarded for it.'],
    ['ruling', 'Brushing your teeth doesn’t break your fast.'], ['ruling', 'Your fast is still valid.'], ['ruling', 'You can make up the days later.'], ['ruling', 'You are exempt from it.'],
    ['when', 'Your plan starts on Monday.'], ['when', 'Ramadan begins in a week.'], ['number', 'Shall we plan for the last ten nights?'], ['when', 'You have 30 days for this.'], ['when', 'It ends in March.'],
  ])('refused as %s: %s', (rule, say) => {
    expect(why(ask(say))).toBe(rule);
    expect(why(plan({ reason: say }))).not.toBe('ok');
  });

  it('“4:30” doesn’t let it say 30 days, and “ten minutes” doesn’t let it name the last ten nights', () => {
    expect(why(ask('It’s 30 nights.'))).toBe('when');
    expect(why(ask('Shall we plan for the last ten nights?'), 'I have ten minutes')).toBe('when');
  });
  it('the name of the goal is read too', () => expect(why(plan({}, { goal: 'Make the most of the blessed month' }))).toBe('reward'));
  it('for a person, distress and under 18 pass through', () => {
    expect(checkRamadan({ kind: 'refer', about: 'health' }, heard)).toEqual({ ok: true, reply: { kind: 'refer', about: 'health' } });
    expect(checkRamadan({ kind: 'distress' }, heard)).toEqual({ ok: true, reply: { kind: 'distress' } });
    expect(checkRamadan({ kind: 'minor' }, heard)).toEqual({ ok: true, reply: { kind: 'minor' } });
  });
});

describe('COACH-RAMADAN: what the coach is told', () => {
  const chat = { areas: [], goals: [], before: [], said: 'I want to read a little', left: 7, most: 3 };
  it('that it’s for Ramadan, and no date', () => {
    const sent = messagesFor({ ...chat, ramadan: true });
    expect(sent[0]!.content).toBe('I want a plan for Ramadan.\n\nI want to read a little');
    expect(sent.at(-1)!.content.startsWith(RAMADAN)).toBe(true);
    expect(JSON.stringify(sent)).not.toMatch(/20\d\d|February|March/);
  });
  it('an ordinary chat is told exactly what it was', () => {
    expect(messagesFor(chat)).toEqual([{ role: 'user', content: 'I want to read a little' }, { role: 'system', content: 'In a plan, suggest at most 3 actions, unless they have asked for more themselves.' }]);
    expect(`${SYSTEM}${JSON.stringify(SHAPE)}`).not.toMatch(/Ramadan/);
  });
});
