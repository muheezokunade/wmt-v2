// @vitest-environment node
// A-03 (#333): Cloudflare Workers Free allows 5 cron triggers per account, and staging and production
// share the account. The repo defined 8. Production gets one cron per Worker (the Worker chooses the
// job inside its handler), and staging Workers get none (run on demand from staging-jobs.yml), except the
// watchdog (AUD-05), which has to run by itself on staging too. That makes 4 of the 5.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ACCOUNT_CRON_LIMIT = 5;
const root = join(__dirname);

/** Every Worker's crons by environment, read from its wrangler.toml ("" is the top level). */
function cronsByWorker(): Record<string, Record<string, string[]>> {
  const out: Record<string, Record<string, string[]>> = {};
  for (const dir of readdirSync(root)) {
    const file = join(root, dir, 'wrangler.toml');
    if (!existsSync(file)) continue;
    const envs: Record<string, string[]> = {};
    let env = '';
    for (const raw of readFileSync(file, 'utf8').split('\n')) {
      const line = raw.replace(/#.*$/, '');
      const section = line.match(/^\s*\[+\s*([^\]]+?)\s*\]+/);
      if (section) {
        const m = section[1].match(/^env\.([^.]+)/);
        env = m ? m[1] : section[1] === 'triggers' ? '' : env === '' ? '' : env;
        continue;
      }
      const crons = line.match(/crons\s*=\s*\[([^\]]*)\]/);
      if (crons) envs[env] = (envs[env] ?? []).concat([...crons[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]));
    }
    out[dir] = envs;
  }
  return out;
}

describe('A-03 cron count on Workers Free', () => {
  const all = cronsByWorker();
  const count = (env: string) => Object.values(all).reduce((n, envs) => n + (envs[env]?.length ?? 0), 0);

  it('reads every Worker (so a new one is counted too)', () => {
    expect(Object.keys(all).sort()).toEqual(expect.arrayContaining(['notify', 'payments']));
  });

  it('staging Workers have no crons (they run on demand), except the watchdog', () => {
    expect(count('staging')).toBe(1);
    expect(all.watchdog.staging).toEqual(['*/5 * * * *']);
    expect(count('')).toBe(0); // a top-level cron would apply to every environment
  });

  it('each production Worker has at most one cron, and the account total fits in 5', () => {
    for (const [worker, envs] of Object.entries(all)) expect(envs.production?.length ?? 0, worker).toBeLessThanOrEqual(1);
    const total = Object.values(all).reduce((n, envs) => n + Object.values(envs).reduce((m, c) => m + c.length, 0), 0);
    expect(total).toBeLessThanOrEqual(ACCOUNT_CRON_LIMIT);
  });

  it('notify and payments run every minute in production, the watchdog every 5', () => {
    expect(all.notify.production).toEqual(['* * * * *']);
    expect(all.payments.production).toEqual(['* * * * *']);
    expect(all.watchdog.production).toEqual(['*/5 * * * *']);
  });
});
