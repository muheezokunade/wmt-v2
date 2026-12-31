// @vitest-environment node
// AP-05 (#279): the weekly look at the slowest queries passes on good input and fails on a deliberately broken one.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { judge, table } from './slow-queries.mjs';

const row = (over = {}) => ({ name: 'my_day', kind: 'function', app: true, calls: 400, mean_ms: 21.5, max_ms: 180, total_ms: 8600, ...over });
const read = (...rows) => ({ since: '2026-12-15T00:00:00Z', statements: rows.length, total_ms: 10000, rows });

describe('AP-05: slowest queries', () => {
  it('passes when everything the app asks for is quick', () => {
    expect(judge(read(row(), row({ name: 'day_results', kind: 'table' })))).toMatchObject({ ok: true, problems: [] });
  });
  it('names what is slow, and its limit', () => {
    expect(judge(read(row({ mean_ms: 812.4 }))).problems).toEqual(['my_day (function) takes 812 ms on average (limit 500)']);
  });
  it('a query run a few times, or a job at night, may take longer', () => {
    expect(judge(read(row({ mean_ms: 9000, calls: 3 }), row({ name: 'run_job', app: false, mean_ms: 4000 }))).ok).toBe(true);
    expect(judge(read(row({ name: 'run_job', app: false, mean_ms: 45000 }))).ok).toBe(false);
  });
  it('fails closed when nothing, or something else, was read', () => {
    for (const bad of [null, {}, { rows: [] }, read(row({ mean_ms: null })), read(row({ calls: 'x' }))]) {
      expect(judge(bad)).toMatchObject({ ok: false, problems: ['no query times could be read from staging'] });
    }
  });
  it('a limit of 0 is the deliberate failure', () => {
    expect(judge(read(row()), 0).ok).toBe(false);
  });
  it('never prints anything but our own plain names', () => {
    const out = table(read(row({ name: "select 'someone@example.test'", kind: 'x' })));
    expect(out).toContain('| other (other) | app | 400 | 21.5 | 180 | 86% |');
    expect(out).not.toContain('example.test');
  });
  it('the read never returns a query\'s text, and is read only', () => {
    const sql = readFileSync(new URL('./slow-queries.sql', import.meta.url), 'utf8');
    expect(sql).toMatch(/^begin read only;$/m);
    expect(sql.slice(sql.indexOf('json_build_object('))).not.toMatch(/'[a-z_]+', *[a-z]+\.query\b/);
  });
  it('the workflow is for staging only', () => {
    const yml = readFileSync(new URL('../../.github/workflows/slow-queries.yml', import.meta.url), 'utf8');
    expect(yml).toContain('environment: staging');
    expect(yml).not.toContain('environment: production');
    expect(yml).toContain('hnrqxljywcecfucvtyrh');
  });
});
