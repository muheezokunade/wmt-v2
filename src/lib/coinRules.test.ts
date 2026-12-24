// SHOW-REWARDS: the coin shop's "How you earn coins" matches what the day engine really pays. Reads the newest
// migration that sets each award, so a change to the engine without this text fails here.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COIN_RULES, INVITE_RULE } from './shop';

const dir = 'supabase/migrations';
const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
/** The text after the newest occurrence of `marker`, across all migrations. */
function newest(marker: string): string {
  for (const f of [...files].reverse()) {
    const sql = readFileSync(join(dir, f), 'utf8');
    const at = sql.lastIndexOf(marker);
    if (at >= 0) return sql.slice(at, at + 400);
  }
  throw new Error(`no migration has ${marker}`);
}
const coins = (what: string) => COIN_RULES.find((r) => r.what === what)?.coins;

describe('SHOW-REWARDS: coin rules', () => {
  it('a day on track and a perfect day pay what close_day pays', () => {
    const day = newest("private.settle('coin_ledger', p_space, p_user, 'day:' || p_day,");
    const m = /when 'perfect' then (\d+) when 'met' then (\d+) else 0/.exec(day);
    expect(m).not.toBeNull();
    expect(coins('A perfect day')).toBe(Number(m![1]));
    expect(coins('A day on track')).toBe(Number(m![2]));
  });
  it('a buddy’s perfect day pays what close_day pays the buddy', () => {
    const buddy = newest("private.settle('coin_ledger', p_space, v_buddy, 'buddy:' || p_user || ':' || p_day,");
    const m = /when v_status = 'perfect' then (\d+) else 0/.exec(buddy);
    expect(m).not.toBeNull();
    expect(coins('Your buddy has a perfect day')).toBe(Number(m![1]));
  });
});

describe('N-84: the invite reward', () => {
  it('matches private.friend_reward()', () => {
    // The newest migration that defines it (a revoke line names it too, so look for its body).
    const bodies = files.map((f) => readFileSync(join(dir, f), 'utf8'))
      .flatMap((sql) => [...sql.matchAll(/function private\.friend_reward\(\)[^;]*?as \$\$ select (\d+) \$\$/g)]);
    const m = bodies.at(-1) ?? null;
    expect(m).not.toBeNull();
    expect(INVITE_RULE.coins).toBe(Number(m![1]));
  });
});
