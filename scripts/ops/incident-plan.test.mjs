// @vitest-environment node
// F-21 (#274): the incident plan must stay usable. Every file it links to exists, every switch, table
// and function it tells someone to use still exists in the database migrations, every Worker it names
// is a real Worker, and it holds no key, token or password.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const planPath = resolve(root, 'docs/ops/incident-response.md');
const plan = existsSync(planPath) ? readFileSync(planPath, 'utf8') : '';
const migrations = readdirSync(resolve(root, 'supabase/migrations'))
  .map((f) => readFileSync(resolve(root, 'supabase/migrations', f), 'utf8')).join('\n');

describe('F-21: incident plan', () => {
  it('F-21: exists and fits on one page', () => {
    expect(plan, 'docs/ops/incident-response.md is missing').not.toBe('');
    expect(plan.split('\n').length).toBeLessThanOrEqual(80);
  });

  it('F-21: covers who is told, the first 15 minutes, stopping harm, a hijacked account and rollback', () => {
    for (const part of ['## Who is told', '## The first 15 minutes', '## Stop the harm', '## A hijacked account', 'Rollback']) {
      expect(plan).toContain(part);
    }
  });

  it('F-21: every linked file exists', () => {
    const links = [...plan.matchAll(/\]\((\.{1,2}\/[^)#]+)(#[^)]*)?\)/g)].map((m) => m[1]);
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(existsSync(resolve(root, 'docs/ops', link)), link).toBe(true);
  });

  it('F-21: the switches, tables and functions it names still exist', () => {
    for (const thing of ['payments_checkout', 'file_uploads', 'public.platform_flags', 'session_guard.check_session',
      'function public.set_member_role', 'audit_log']) {
      expect(migrations, thing).toContain(thing);
    }
    for (const worker of ['wmt-payments', 'wmt-notify']) {
      const tomls = readdirSync(resolve(root, 'workers')).map((w) => resolve(root, 'workers', w, 'wrangler.toml')).filter(existsSync);
      expect(tomls.some((t) => readFileSync(t, 'utf8').includes(`name = "${worker}"`)), worker).toBe(true);
      expect(plan).toContain(worker);
    }
  });

  it('F-21: holds no key, token or password', () => {
    expect(plan).not.toMatch(/sb_secret_[A-Za-z0-9]|sk_(test|live)_[A-Za-z0-9]|eyJ[A-Za-z0-9_-]{10,}\.|ghp_[A-Za-z0-9]{10,}/);
  });
});
