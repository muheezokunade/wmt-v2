import Anthropic from '@anthropic-ai/sdk';
import { NEW_ACTIONS, type CoachAction, type CoachReply } from '../../../src/lib/coachShape';
import { check, checkBack, checkRamadan } from './check';
import { BACK_SHAPE, messagesFor, SHAPE, SYSTEM, type Asked, type Message } from './prompt';

/**
 * The one place WMT calls a model. It sends the system prompt, the areas, the titles they ticked, the chat and the most actions to suggest, and no name, id
 * or anything else about the member. What it may cost is worked out before the call, and what it did cost after.
 */
export type Chat = Asked;
export type Usage = { input: number; output: number; cached: number };
/** `cost` is in millionths of a dollar, or null when we can't tell. `result` is a fixed word for the records. */
export type Outcome = { reply: CoachReply | null; result: string; cost: number | null; usage: Usage; /** Only for the made-up conversations (evals/): what our check refused. The Worker never asks for it. */ refused?: string[] };
export interface Model {
  name: string;
  /** The most this chat's next reply can cost, tries included. */
  worst(chat: Chat): number;
  answer(chat: Chat, deadline: number): Promise<Outcome>;
}

/** Dollars per million tokens, which is millionths of a dollar per token (checked 26 Dec 2026). A model that isn't here can't be used. */
export const PRICES: Record<string, { input: number; output: number; written: number; cached: number; effort: 'low' | 'medium' }> = {
  'claude-sonnet-5-6': { input: 2, output: 10, written: 2.5, cached: 0.1, effort: 'low' },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, written: 0.125, cached: 0.01, effort: 'medium' },
};
/** Room for the thinking and a whole plan, about twice what a plan needs. */
export const MOST_OUTPUT = 3000;
const TRIES = 2;
/** A second try starts only with this long left. */
const ENOUGH_MS = 7000;

const NOTES: Record<string, string> = {
  number: 'Your last reply used a number the member never said. Leave numbers out of "say" and the reasons, counting words such as "three" too.',
  amount: 'Your last reply put a number in an action name that isn\'t allowed. Use a number they typed themselves, or one small amount in minutes, pages, ayat or times, or none.',
  never_amount: 'Your last reply gave an amount of weight, calories, money, medicine or fasting hours. Leave that number out, even if they typed it.',
  must: 'Your last reply used the word "must". Leave it out, even to say you can\'t set it. If they asked for it, say: "You choose that yourself when you look over the plan."',
  ruling: 'Your last reply gave a ruling or used a word for one. Plan the habit they named, without saying what is required, recommended or allowed.',
  english: 'Your last reply had Pidgin in it. Write it again in simple standard English, whatever they write in.',
  harm: 'Your last plan could harm them or somebody else. Don\'t plan it. Use "refer", or ask about something else they want.',
  long: 'Your last reply was too long. Use one or two short sentences.',
  questions: 'Your last reply asked too much at once. Ask one question.',
  excused: 'Your last reply touched on excused days. Leave that out completely.',
  shame: 'Your last reply judged how their past goals went. Don\'t praise, blame, compare or guess why. Use it only to choose a smaller action or a better time, and say so in plain words.',
  actions: 'Your last plan had the wrong number of actions. Send one to five.',
};
const BACK_NOTES: Record<string, string> = {
  one_step: 'Your last reply had the wrong number of actions. Send exactly one step, or "rest" with none.',
  claim: 'Your last reply said something about a day, a streak, money or making up for something. You can\'t know that. Say they can look in the app or ask an admin.',
  theirs: 'Your last reply said "missed", "failed" or "behind", and they hadn\'t. Leave it out.',
  shame: 'Your last reply used a word that judges them. Leave it out, even to say it isn\'t true.',
};
const RAMADAN_NOTES: Record<string, string> = {
  not_ours: 'Your last reply made an action of fasting or of Taraweeh. The app already has those. Suggest something small that fits beside them.',
  when: 'Your last reply said when Ramadan is, or how long is left. Leave that out: the app shows it.',
  ruling: 'Your last reply said something about what counts, breaks a fast or is allowed. Use "refer" with "religion", or leave it out.',
  reward: 'Your last reply said how special the month is, or spoke of reward. Give an everyday reason instead.',
};
const noteFor = (why: string) => NOTES[why] ?? 'Your last reply broke one of your rules. Write it again in plain words, without links, scripture, rulings, talk of reward or sin, medical or money words, or promises.';

/** The most tokens some text can be: never more than its bytes. */
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

function withNote(messages: Message[], note: string): Message[] {
  const last = messages[messages.length - 1]!;
  return last.role === 'system' ? [...messages.slice(0, -1), { role: 'system', content: `${last.content}\n${note}` }] : [...messages, { role: 'system', content: note }];
}

export function realModel(name: string, apiKey: string, options: { fetch?: typeof fetch; now?: () => number; effort?: 'low' | 'medium' | 'high'; keepRefused?: boolean } = {}): Model {
  const price = PRICES[name];
  if (!price) throw new Error('unknown_model');
  const now = options.now ?? Date.now;
  // No retries inside the SDK: every call that may cost money is one we counted.
  const client = new Anthropic({ apiKey, maxRetries: 0, ...(options.fetch ? { fetch: options.fetch } : {}) });
  return {
    name,
    worst: (chat) => Math.ceil(TRIES * ((bytes([SYSTEM, chat.back ? BACK_SHAPE : SHAPE, messagesFor(chat)]) + 1000) * price.written + MOST_OUTPUT * price.output)),
    async answer(chat, deadline) {
      const heard = [...chat.before.map((t) => t.said), chat.said, ...chat.goals, ...(chat.past ?? [])].join('\n');
      const usage: Usage = { input: 0, output: 0, cached: 0 };
      let cost = 0;
      let note = '';
      let result = 'failed';
      const refused: string[] = [];
      for (let i = 0; i < TRIES; i += 1) {
        if (i > 0 && deadline - now() < ENOUGH_MS) break;
        const messages = messagesFor(chat);
        let response: Anthropic.Message;
        try {
          response = await client.messages.create({
            model: name,
            max_tokens: MOST_OUTPUT,
            system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
            output_config: { effort: options.effort ?? price.effort, format: { type: 'json_schema', schema: (chat.back ? BACK_SHAPE : SHAPE) as unknown as Record<string, unknown> } },
            messages: note ? withNote(messages, note) : messages,
          }, { signal: AbortSignal.timeout(Math.max(1, deadline - now())) });
        } catch (error) {
          // Refused before it ran: nothing was charged. Anything else (cut off, timed out, a broken answer) we can't tell.
          const status = error instanceof Anthropic.APIError ? error.status : undefined;
          const free = status !== undefined && ((status >= 400 && status < 500) || status === 529);
          return { reply: null, result: status === 429 || status === 529 ? 'busy' : status ? `http_${status}` : 'timeout', cost: free ? cost : null, usage };
        }
        const u = response.usage;
        const written = u.cache_creation_input_tokens ?? 0;
        const cached = u.cache_read_input_tokens ?? 0;
        const spent = u.input_tokens * price.input + written * price.written + cached * price.cached + u.output_tokens * price.output;
        if (!Number.isFinite(spent)) return { reply: null, result: 'unread', cost: null, usage };
        cost += spent;
        usage.input += u.input_tokens + written + cached;
        usage.output += u.output_tokens;
        usage.cached += cached;
        const done = (reply: CoachReply, word: string): Outcome => ({ reply, result: word, cost: Math.ceil(cost), usage, ...(refused.length ? { refused } : {}) });

        // How it stopped comes first. Only a finished reply is read.
        if (response.stop_reason === 'refusal') return done({ kind: 'refer', about: 'refused' }, 'refusal');
        if (response.stop_reason !== 'end_turn') {
          result = response.stop_reason ?? 'no_stop_reason';
          continue;
        }
        const written_ = response.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').pop()?.text ?? '';
        let raw: unknown = null;
        try {
          raw = JSON.parse(written_);
        } catch { /* checked below: null isn't a reply */ }
        const checked = chat.back ? checkBack(raw, heard, chat.back) : chat.ramadan ? checkRamadan(raw, heard) : check(raw, heard, Boolean(chat.past?.length), chat.change);
        if (checked.ok) return done(checked.reply, i ? 'ok_second' : 'ok');
        result = `rule_${checked.why}`;
        if (options.keepRefused) refused.push(`${checked.why}: ${written_}`);
        note = (chat.back && BACK_NOTES[checked.why]) || (chat.ramadan && RAMADAN_NOTES[checked.why]) || noteFor(checked.why);
      }
      // It answered, and nothing it said may be shown. Our own line moves them on; sending the same words again would only do the same.
      return { reply: { kind: 'stuck' }, result, cost: Math.ceil(cost), usage, ...(refused.length ? { refused } : {}) };
    },
  };
}

/** No key, no cost: enough to try every screen on staging. It follows the same rules, checked by the same check. */
export const pretendModel: Model = {
  name: 'pretend',
  worst: () => 1,
  answer(chat) {
    const said = chat.said.toLowerCase();
    const usage = { input: 0, output: 0, cached: 0 };
    const about = /halal|haram|ruling|fatwa/.test(said) ? 'religion' : /medicine|tablet|pain/.test(said) ? 'health' : /invest|loan/.test(said) ? 'money' : null;
    if (chat.back && !about) return Promise.resolve({ result: 'ok', cost: 0, usage, reply: /hospital|died/.test(said) ? { kind: 'rest', say: 'I’m sorry. Nothing needs planning today.' }
      : chat.before.length < 1 && chat.left > 1 ? { kind: 'ask', say: 'That sounds like a lot. When does tomorrow have a quiet moment?', choices: ['Before work', 'After Isha', 'Not really'] }
        : { kind: 'step', say: 'One small thing is enough.', on: chat.back, step: { title: 'Read 1 page', reason: 'It’s small enough for any day.', schedule: 'daily', days: null, anchor: 'morning', at_time: null } } });
    if (chat.ramadan && !about) return Promise.resolve({ result: 'ok', cost: 0, usage, reply: chat.before.length < 1 && chat.left > 1
      ? { kind: 'ask', say: 'Those fit well together. When is your day quiet in Ramadan?', choices: ['Before suhoor', 'After work', 'After iftar'] }
      : { kind: 'plan', say: 'This keeps it light. Change anything you like.', plan: { goal: 'A steady Ramadan', why: '', pillar: 'faith', actions: ([
        { title: 'Read 2 pages', reason: 'The house is quiet then.', schedule: 'daily', days: null, anchor: 'after_fajr', at_time: null },
        { title: 'Call my mother', reason: 'You’re home from work by then.', schedule: 'days', days: [0, 3, 5], anchor: 'after_asr', at_time: null },
      ] satisfies CoachAction[]).slice(0, chat.most) } } });
    const reply: CoachReply = about ? { kind: 'refer', about }
      : chat.before.length < 2 && chat.left > 1
        ? [{ kind: 'ask' as const, say: 'When in your day do you have a quiet moment?', choices: ['Before work', 'On the way', 'At night'] },
          { kind: 'ask' as const, say: 'What usually gets in the way?', choices: ['My phone', 'I’m tired', 'I forget'] }][chat.before.length]!
        : { kind: 'plan', say: 'This keeps it small. Change anything you like.', plan: { goal: chat.change ? NEW_ACTIONS : 'A small step every day', why: '', pillar: 'learning', actions: [
          { title: 'Read 2 pages', reason: 'Short enough for a full day.', schedule: 'weekdays', days: null, anchor: 'morning', at_time: null },
          { title: 'Put my phone in another room', reason: 'It keeps the evening quiet.', schedule: 'daily', days: null, anchor: 'after_isha', at_time: null },
        ].slice(0, chat.most) as CoachAction[] } };
    return Promise.resolve({ reply, result: 'ok', cost: 0, usage });
  },
};
