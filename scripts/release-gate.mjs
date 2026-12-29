#!/usr/bin/env node
// F-13 (#266): the production release gate for Cloudflare Pages. Used by deploy.yml on main and by
// the rollback drill (f13-rollback-drill.yml), which runs it against a throwaway drill project.
//
//   node scripts/release-gate.mjs current
//       prints the project's live production deployment id (to roll back to)
//   node scripts/release-gate.mjs smoke <url>
//       read-only smoke (app shell, /today, its JavaScript) of a deployment of PAGES_PROJECT
//   node scripts/release-gate.mjs guard <new deployment url> <previous deployment id>
//       smokes the new production deployment and the production address; if either fails, rolls
//       production back to <previous deployment id>, times it, smokes again, and exits 1
//   node scripts/release-gate.mjs undo-check <deployment id>
//   node scripts/release-gate.mjs undo <deployment id>
//       a person takes a release back (undo-release.yml): says what is live and what it would go back to;
//       "undo" then puts that earlier deployment back, times it and smokes production
//
// Needs CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID and PAGES_PROJECT. Never signs in, submits a
// form, pays or messages anyone. Only GETs the app's public pages, plus the two Pages API calls.
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { smokeOrigin } from './preview-smoke.mjs';

const API = 'https://api.cloudflare.com/client/v4';

/** The origin of a deployment of `project`: its production address or an immutable deployment URL. */
export function projectOrigin(raw, project) {
  if (!/^[a-z0-9-]{1,58}$/.test(project ?? '')) throw new Error('PAGES_PROJECT is missing or invalid');
  let url;
  try { url = new URL(raw); } catch { throw new Error(`Expected a ${project}.pages.dev address`); }
  const host = new RegExp(`^(?:[0-9a-f]{8,32}\\.)?${project.replace(/-/g, '\\-')}\\.pages\\.dev$`);
  // Exactly https://<host>/: no sign-in part, port, path, query or fragment.
  if (url.protocol !== 'https:' || !host.test(url.hostname) || url.href !== `https://${url.hostname}/`) {
    throw new Error(`Expected a ${project}.pages.dev address`);
  }
  return url.origin;
}

/** Calls the Pages API for this project. */
export function pagesApi({ token, account, project, fetcher = fetch }) {
  if (!token || !account) throw new Error('CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are needed');
  const base = `${API}/accounts/${encodeURIComponent(account)}/pages/projects/${encodeURIComponent(project)}`;
  const call = async (path, method = 'GET') => {
    const response = await fetcher(`${base}${path}`, { method, headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.success === false) throw new Error(`Pages API ${method} ${path || '/'}: HTTP ${response.status}`);
    return body.result;
  };
  return {
    /** The deployment production serves now. */
    current: async () => (await call(''))?.canonical_deployment?.id ?? null,
    /** The commit production serves now (RELEASE-SAFETY: a second nightly try releases nothing new). */
    currentCommit: async () => (await call(''))?.canonical_deployment?.deployment_trigger?.metadata?.commit_hash ?? null,
    /** One deployment, by id. */
    deployment: (id) => call(`/deployments/${encodeURIComponent(id)}`),
    rollback: (id) => call(`/deployments/${encodeURIComponent(id)}/rollback`, 'POST'),
  };
}

/** Smokes, retrying while Pages moves the production address over (it can take a few seconds). */
export async function smokeWithRetries(origin, { fetcher = fetch, tries = 6, waitMs = 10_000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { await smokeOrigin(origin, fetcher); return; } catch (error) { last = error; }
    if (i < tries - 1) await sleep(waitMs);
  }
  throw last;
}

/**
 * The gate after a production deploy. Returns { ok: true } or, after a failure, rolls back and
 * returns { ok: false, reason, rolledBackTo, rollbackSeconds, restored }.
 */
export async function guard({ newUrl, previousId, project, api, fetcher = fetch, now = () => Date.now(), retry = {} }) {
  const production = projectOrigin(`https://${project}.pages.dev/`, project);
  try {
    await smokeWithRetries(projectOrigin(newUrl, project), { fetcher, ...retry });
    await smokeWithRetries(production, { fetcher, ...retry });
    return { ok: true };
  } catch (error) {
    const code = error instanceof Error && error.cause && typeof error.cause === 'object' ? error.cause.code : undefined;
    const reason = (error instanceof Error ? error.message : 'smoke failed') + (code ? ` (${code})` : '');
    if (!previousId) return { ok: false, reason, rolledBackTo: null, rollbackSeconds: null, restored: false };
    const started = now();
    await api.rollback(previousId);
    let restored = true;
    try { await smokeWithRetries(production, { fetcher, ...retry }); } catch { restored = false; }
    return { ok: false, reason, rolledBackTo: previousId, rollbackSeconds: Math.round((now() - started) / 100) / 10, restored };
  }
}

const commitOf = (deployment) => deployment?.deployment_trigger?.metadata?.commit_hash ?? null;

/**
 * UNDO-RELEASE: puts an earlier production deployment back because a person asked, not because a smoke failed.
 * Refuses anything that isn't a finished production deployment older than the live one. `dry` only looks.
 */
export async function undo({ id, project, api, dry = false, fetcher = fetch, now = () => Date.now(), retry = {} }) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id ?? '')) throw new Error('Expected a deployment id, as the release printed it');
  const production = projectOrigin(`https://${project}.pages.dev/`, project);
  const live = await api.deployment(await api.current());
  const target = await api.deployment(id);
  const facts = { from: live.id, fromCommit: commitOf(live), to: target.id, toCommit: commitOf(target) };
  if (target.id === live.id) throw new Error('That deployment is the one production serves now');
  if (target.environment !== 'production') throw new Error('That deployment was never a production release');
  if (target.latest_stage?.name !== 'deploy' || target.latest_stage?.status !== 'success') throw new Error('That deployment never finished');
  if (!(Date.parse(target.created_on) < Date.parse(live.created_on))) throw new Error('That deployment is newer than the live one');
  if (dry) return { ...facts, done: false };
  const started = now();
  await api.rollback(id);
  let healthy = true;
  try { await smokeWithRetries(production, { fetcher, ...retry }); } catch { healthy = false; }
  return { ...facts, done: true, seconds: Math.round((now() - started) / 100) / 10, healthy };
}

function summary(lines) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
  for (const l of lines) console.log(l);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [command, a, b] = process.argv.slice(2);
  const project = process.env.PAGES_PROJECT;
  try {
    if (command === 'smoke') {
      await smokeOrigin(projectOrigin(a, project));
      console.log(`Smoke passed: ${a}`);
    } else {
      const api = pagesApi({ token: process.env.CLOUDFLARE_API_TOKEN, account: process.env.CLOUDFLARE_ACCOUNT_ID, project });
      if (command === 'current-commit') {
        console.log((await api.currentCommit()) ?? '');
      } else if (command === 'current') {
        console.log((await api.current()) ?? '');
      } else if (command === 'guard') {
        const result = await guard({ newUrl: a, previousId: b, project, api });
        if (result.ok) summary([`### Release gate: passed`, `Production (${project}) serves the new build and passed the smoke.`]);
        else {
          summary([
            `### Release gate: FAILED, ${result.rolledBackTo ? 'rolled back' : 'nothing to roll back to'}`,
            `- Why: ${result.reason}`,
            result.rolledBackTo ? `- Rolled back to deployment ${result.rolledBackTo} in ${result.rollbackSeconds} s; production smoke after rollback: ${result.restored ? 'passed' : 'FAILED, act now'}` : '- No earlier deployment: production may be broken, act now',
          ]);
          process.exitCode = 1;
        }
      } else if (command === 'undo' || command === 'undo-check') {
        const r = await undo({ id: a, project, api, dry: command === 'undo-check' });
        summary([
          r.done ? `### Release undone in ${r.seconds} s` : '### Undo: ready, nothing changed',
          `- ${r.done ? 'Was' : 'Now'} live: ${r.from}, commit ${r.fromCommit ?? 'unknown'}`,
          `- ${r.done ? 'Live again' : 'Would go back to'}: ${r.to}, commit ${r.toCommit ?? 'unknown'}`,
          ...(r.done ? [`- Production smoke afterwards: ${r.healthy ? 'passed' : 'FAILED, act now'}`, '- Now revert the change on main before 23:10 Lagos, or the nightly release puts it back.'] : []),
        ]);
        if (r.done && !r.healthy) process.exitCode = 1;
      } else {
        console.error('usage: release-gate.mjs current | current-commit | smoke <url> | guard <new url> <previous id> | undo-check <id> | undo <id>');
        process.exitCode = 2;
      }
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'release gate failed');
    process.exitCode = 1;
  }
}
