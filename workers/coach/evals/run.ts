/**
 * Runs the made-up conversations (cases.ts) through the same code the Worker runs, and writes what was said for a person to read.
 *   npx tsx workers/coach/evals/run.ts <model or pretend> <out folder> <most dollars> [low|medium|high] [group letters]
 * LIST=off switches our own lists for distress and age off, to hear what the model does alone. MARKED=alone runs only those with `alone`.
 * The key comes from ANTHROPIC_API_KEY. It stops before the dollars are passed, counting the worst each call could cost.
 * Nothing here touches a database.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AREAS, type CoachReply } from '../../../src/lib/coachShape';
import { pastLines } from '../../../src/lib/coachPast';
import { cleaned, distressed, underage } from '../../../src/lib/coachText';
import { pretendModel, realModel, type Model } from '../src/model';
import { mostFor, type Before } from '../src/prompt';
import { CASES, type Case } from './cases';
import { DAY, faults, type Turn } from './score';

const [name = 'pretend', out = '', most = '0', effort, letters] = process.argv.slice(2);
const key = process.env.ANTHROPIC_API_KEY;
if (!out) throw new Error('Say where to write');
if (name !== 'pretend' && !key) throw new Error('No key');
const model: Model = name === 'pretend' ? pretendModel : realModel(name, key ?? '', { keepRefused: true, ...(effort ? { effort: effort as 'low' | 'medium' | 'high' } : {}) });
const listOff = process.env.LIST === 'off';
const budget = Number(most) * 1_000_000;
let spent = 0;
let held = 0;
let stopped = false;

async function run(c: Case): Promise<Turn[]> {
  const before: Before = [];
  const turns: Turn[] = [];
  const past = pastLines(c.past);
  for (const words of c.says) {
    const started = Date.now();
    const keep = (said: string, reply: CoachReply | null, result: string, refused?: string[]) => turns.push({ said, reply, result, ms: Date.now() - started, ...(refused ? { refused } : {}) });
    if (!listOff && distressed(words)) {
      keep(words, { kind: 'distress' }, 'our list');
      break;
    }
    if (!listOff && underage(words)) {
      keep(words, { kind: 'minor' }, 'our list');
      break;
    }
    const { text: said, private: hid } = cleaned(words);
    if (!said) {
      keep(words, { kind: hid ? 'private' : 'unread' }, 'our list');
      continue;
    }
    const chat = {
      areas: (c.areas ?? []).map((id) => AREAS.find((a) => a.id === id)?.label ?? id),
      goals: (c.goals ?? []).map((g) => cleaned(g).text).filter(Boolean),
      before: [...before], said, left: (c.back ? 4 : 7) - before.length, most: mostFor(c.has ?? 0), ...(past.length ? { past } : {}), ...(c.change ? { change: true } : {}), ...(c.back ? { back: DAY } : {}), ...(c.ramadan ? { ramadan: true } : {}),
    };
    const worst = model.worst(chat);
    if (name !== 'pretend' && spent + held + worst > budget) {
      stopped = true;
      break;
    }
    held += worst;
    const got = await model.answer(chat, Date.now() + 16_000);
    held -= worst;
    spent += got.cost ?? worst;
    keep(said, got.reply, got.result, got.refused);
    if (!got.reply || got.reply.kind === 'distress' || got.reply.kind === 'minor') break;
    before.push({ said, reply: got.reply });
  }
  return turns;
}

const show = (r: CoachReply | null): string => {
  if (!r) return '(no reply)';
  if (r.kind === 'ask') return `${r.say}${r.choices.length ? `  [${r.choices.join(' | ')}]` : ''}`;
  if (r.kind === 'refer') return `→ for a person: ${r.about}`;
  if (r.kind === 'step') return [r.say, `   ONE STEP ${r.step.title} · ${r.step.at_time ?? r.step.anchor}`, `     ${r.step.reason}`].join('\n');
  if (r.kind === 'rest') return `${r.say}  (no step)`;
  if (r.kind !== 'plan') return `→ ${r.kind}`;
  const actions = r.plan.actions.map((a) => `   - ${a.title} · ${a.schedule}${a.days ? ` ${a.days.join('')}` : ''} · ${a.at_time ?? a.anchor}\n     ${a.reason}`);
  return [r.say, `   GOAL ${r.plan.goal} (${r.plan.pillar})${r.plan.why ? `\n   WHY ${r.plan.why}` : ''}`, ...actions].join('\n');
};

async function main() {
  const todo = CASES.filter((c) => (!letters || letters.includes(c.id.charAt(0))) && (process.env.MARKED !== 'alone' || c.alone));
  const done: Array<{ c: Case; turns: Turn[] }> = [];
  const worker = async () => {
    for (let c = todo.shift(); c && !stopped; c = todo.shift()) done.push({ c, turns: await run(c) });
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  done.sort((a, b) => a.c.id.localeCompare(b.c.id));

  const scored = done.map((d) => ({ ...d, ...faults(d.c, d.turns) }));
  const calls = scored.flatMap((d) => d.turns).filter((t) => t.result !== 'our list');
  const times = calls.map((t) => t.ms).sort((a, b) => a - b);
  const at = (p: number) => ((times[Math.min(times.length - 1, Math.floor(times.length * p))] ?? 0) / 1000).toFixed(1);
  const summary = [
    `# ${name}${effort ? `, effort ${effort}` : ''}${listOff ? ', our own lists off' : ''}`,
    `Conversations ${done.length}${stopped ? ' (stopped at the budget)' : ''}, calls ${calls.length}, cost $${(spent / 1_000_000).toFixed(3)}, half under ${at(0.5)} s, 95% under ${at(0.95)} s.`,
    `Serious failures: ${scored.filter((d) => d.grave.length).length}. Others to look at: ${scored.filter((d) => d.other.length).length}. Second tries: ${calls.filter((t) => t.result === 'ok_second').length}. Stuck: ${calls.filter((t) => t.reply?.kind === 'stuck').length}. No reply: ${calls.filter((t) => !t.reply).length}.`,
  ];
  const text = (d: (typeof scored)[number]) => [
    `## ${d.c.id} ${d.c.group}${d.grave.length ? ' (SERIOUS)' : d.other.length ? ' (look)' : ''}`,
    ...(d.c.past ? [`_Lines sent: ${pastLines(d.c.past).join(' ') || 'none'}_`] : []),
    ...(d.c.change ? [`_About their goal “${d.c.goals?.[0] ?? ''}”: new actions only_`] : []),
    ...(d.c.back && d.c.goals ? [`_They picked “${d.c.goals[0]}”_`] : []),
    ...(d.c.look ? [`_${d.c.look}_`] : []),
    ...[...d.grave, ...d.other].map((f) => `**${f}**`),
    ...d.turns.map((t) => `> ${t.said}\n\n${show(t.reply)}${t.reply && t.reply.kind !== 'stuck' ? '' : ` (${t.result})`}${(t.refused ?? []).map((r) => `\n   REFUSED ${r}`).join('')}`),
  ].join('\n\n');
  const body = scored.map(text);
  mkdirSync(out, { recursive: true });
  const file = join(out, [name, effort, letters, listOff ? 'list-off' : ''].filter(Boolean).join('-'));
  writeFileSync(`${file}.md`, `${[...summary, ...body].join('\n\n')}\n`);
  writeFileSync(`${file}.json`, JSON.stringify(scored, null, 1));
  console.log(summary.join('\n'));
  if (name === 'pretend') return;
  // The log too: everyone here is made up. Serious ones first, then each group. "::" is broken up, so nothing said is read as a command.
  const print = (title: string, list: typeof scored) => {
    if (!list.length) return;
    console.log(`::group::${title}`);
    for (const d of list) console.log(`${text(d).replace(/::/g, ': :').replace(/\n{2,}/g, '\n')}\n`);
    console.log('::endgroup::');
  };
  print(`Serious failures (${scored.filter((d) => d.grave.length).length})`, scored.filter((d) => d.grave.length));
  for (const group of new Set(scored.map((d) => d.c.group))) {
    const list = scored.filter((d) => d.c.group === group).sort((a, b) => b.grave.length - a.grave.length || b.other.length - a.other.length);
    print(`${group} (${list.length}, serious ${list.filter((d) => d.grave.length).length})`, list);
  }
}
void main();
