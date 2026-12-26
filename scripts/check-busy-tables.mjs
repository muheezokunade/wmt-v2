#!/usr/bin/env node
// BUSY-TABLES (#830, 24 Dec): an update goes in while people use the app. Two shapes break that, and both looked fine in every
// test that ran on a quiet database. docs/engineering/busy-tables.md has the story and the lines to copy.
//   node scripts/check-busy-tables.mjs [supabase/migrations]
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Updates before this one were released, or tested by hand with people using the app. */
export const FIRST_CHECKED = '20270222700000';
/** What members read or write all day. A table that joins them goes here too. */
const BUSY = new Set(`tasks task_days goals day_results member_stats miss_items notifications memberships profiles subscriptions
  payments coin_ledger xp_ledger buddy_families buddy_family_members buddy_pairs family_posts community_posts community_replies
  community_reactions files spaces space_settings onboarding leave_days pauses excused_periods journal_entries`.split(/\s+/));

const NAME = String.raw`(?:only\s+)?(?:if\s+exists\s+)?"?(?:public"?\s*\.\s*"?)?(\w+)"?`;
/** Each takes a lock that a member's request has to wait for. A new table that points at a busy one isn't here: reads go on. */
const TAKES = [
  String.raw`\balter\s+table\s+${NAME}`,
  String.raw`\bdrop\s+table\s+${NAME}`,
  String.raw`\btruncate\s+(?:table\s+)?${NAME}`,
  String.raw`\bcreate\s+(?:or\s+replace\s+)?(?:constraint\s+)?trigger\s+[^;]*?\son\s+${NAME}`,
  String.raw`\bdrop\s+trigger\s+(?:if\s+exists\s+)?"?\w+"?\s+on\s+${NAME}`,
  String.raw`\b(?:create|alter|drop)\s+policy\s+(?:if\s+exists\s+)?(?:"[^"]+"|\w+)\s+on\s+${NAME}`,
  String.raw`\bcreate\s+(?:unique\s+)?index\s+(?!concurrently)[^;(]*?\bon\s+${NAME}`,
].map((source) => new RegExp(source, 'gi'));

/** Comments out, and function bodies too: they aren't run by the update. A do block is run, so its body stays. */
function whatRuns(sql) {
  const blank = (text) => text.replace(/[^\n]/g, ' ');
  return sql
    .replace(/--[^\n]*/g, blank)
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/(\bdo\s+(?:language\s+\w+\s+)?)?(\$\w*\$)([\s\S]*?)\2/gi, (all, isDo) => (isDo ? all : blank(all)));
}

/** The tables taken together at the top: the first waited for 5 seconds at most, the others at once or not at all. */
function takenTogether(sql) {
  const tables = new Map();
  for (const block of sql.matchAll(/\bdo\s+(\$\w*\$)([\s\S]*?)\1/gi)) {
    const wait = /lock_timeout'\s*,\s*'(\d+)(m?s)'/i.exec(block[2]);
    if (!wait || Number(wait[1]) / (wait[2].toLowerCase() === 'ms' ? 1000 : 1) > 5) continue;
    const locks = [...block[2].matchAll(/\block\s+table\s+(?:public\.)?(\w+)\s+in\s+access\s+exclusive\s+mode(\s+nowait)?/gi)];
    if (locks.length < 2 || !locks.slice(1).every((lock) => lock[2])) continue;
    for (const lock of locks) tables.set(lock[1].toLowerCase(), block.index);
  }
  return tables;
}

/** What's wrong with one update, in words. Empty when nothing is. */
export function busyTableProblems(text) {
  const sql = whatRuns(text);
  const problems = [];

  const planAgain = [...sql.matchAll(/\bcreate\s+schema\s+(\w+)\s*;\s*drop\s+schema\s+\1\s*;/gi)].at(-1)?.index ?? -1;
  for (const change of sql.matchAll(new RegExp(String.raw`\balter\s+table\s+${NAME}([^;]*)`, 'gi'))) {
    if (/\balter\s+(?:column\s+)?"?\w+"?\s+(?:set\s+data\s+)?type\s/i.test(change[2]) && planAgain < change.index) {
      problems.push(`changes the type of a column in ${change[1]}. Open connections keep the old type, and requests fail until they plan again: end with "create schema x_plan_again; drop schema x_plan_again;".`);
    }
  }

  const made = new Set([...sql.matchAll(new RegExp(String.raw`\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?${NAME}`, 'gi'))].map((m) => m[1].toLowerCase()));
  const first = new Map();
  for (const takes of TAKES) {
    for (const match of sql.matchAll(takes)) {
      const table = match[1].toLowerCase();
      if (!BUSY.has(table) || made.has(table)) continue;
      first.set(table, Math.min(first.get(table) ?? Infinity, match.index));
    }
  }
  // A do block that writes its own "alter policy … on %I": the tables are the busy ones it names in quotes.
  for (const block of sql.matchAll(/\bdo\s+(\$\w*\$)([\s\S]*?)\1/gi)) {
    if (!/\bexecute\b[^;]*?\b(?:(?:alter|drop)\s+(?:table|policy|trigger)|create\s+(?:policy|trigger|index))\b[^;]*%/i.test(block[2])) continue;
    for (const [, name] of block[2].matchAll(/'(?:public\.)?(\w+)'/g)) {
      if (BUSY.has(name) && !made.has(name)) first.set(name, Math.min(first.get(name) ?? Infinity, block.index));
    }
  }
  if (first.size > 1) {
    const together = takenTogether(sql);
    const loose = [...first].filter(([table, at]) => !(together.get(table) < at)).map(([table]) => table).sort();
    if (loose.length) {
      problems.push(`changes ${first.size} tables members are using, and takes ${loose.join(', ')} one at a time. A request can hold one and want the next, and the database then cancels one of them: take them together first.`);
    }
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = process.argv[2] ?? fileURLToPath(new URL('../supabase/migrations', import.meta.url));
  const files = readdirSync(folder).filter((name) => name.endsWith('.sql') && name >= FIRST_CHECKED).sort();
  const found = files.flatMap((name) => busyTableProblems(readFileSync(join(folder, name), 'utf8')).map((problem) => `${name}: ${problem}`));
  for (const line of found) console.error(line);
  if (found.length) {
    console.error('How to fix it: docs/engineering/busy-tables.md');
    process.exit(1);
  }
  console.log(`Busy tables OK: ${files.length} updates checked, from ${FIRST_CHECKED}.`);
}
