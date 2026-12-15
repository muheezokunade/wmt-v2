// @vitest-environment node
// F-19 (#304 follow-up): docs/security/f19-review.md must cover every Tier 1 and Tier 2 SECURITY DEFINER
// function that a signed-in member can call, as the inventory script finds them in the migrations today.
// A new money, role or membership function that members can call fails this until someone reviews it.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const reviewPath = resolve(root, 'docs/security/f19-review.md');
const review = existsSync(reviewPath) ? readFileSync(reviewPath, 'utf8') : '';

function memberCallableTier12() {
  const out = execFileSync('python3', ['scripts/security/definer-inventory.py'], { cwd: root, encoding: 'utf8' });
  const names = [];
  let inTier = false;
  for (const line of out.split('\n')) {
    if (line.startsWith('## ')) inTier = /^## Tier [12] /.test(line);
    if (!inTier || !line.startsWith('| `')) continue;
    const cells = line.split('|').map((c) => c.trim());
    if (!/\b(anon|members)\b/.test(cells[2])) continue;
    const m = cells[1].match(/^`(?:public|private)\.([a-z0-9_]+)\(/);
    if (m) names.push(m[1]);
  }
  return names;
}

describe('F-19: definer review', () => {
  it('F-19: the review exists and answers both questions', () => {
    expect(review, 'docs/security/f19-review.md is missing').not.toBe('');
    expect(review).toContain('## 1. Member-callable functions in Tier 1 and Tier 2');
    expect(review).toContain('## 2. Worker paths that use the service-role key');
  });

  it('F-19: every member-callable Tier 1 and 2 function is reviewed', () => {
    const names = memberCallableTier12();
    expect(names.length).toBeGreaterThanOrEqual(25);
    const missing = names.filter((n) => !review.includes('`' + n + '`'));
    expect(missing, 'add these to docs/security/f19-review.md').toEqual([]);
  });

  it('F-19: every Worker that holds the service key is covered', () => {
    for (const w of ['payments', 'notify', 'registration']) {
      expect(readFileSync(resolve(root, `workers/${w}/wrangler.toml`), 'utf8')).toMatch(/name\s*=/);
      expect(review).toContain(w);
    }
  });

  it('F-19: its links resolve', () => {
    for (const [, href] of review.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g)) {
      if (/^https?:/.test(href)) continue;
      expect(existsSync(resolve(root, 'docs/security', href)), href).toBe(true);
    }
  });
});
