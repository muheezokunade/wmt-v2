// @vitest-environment node
// CI-PRIVATE (#27, Reviewer 18 Dec 5:05pm): the daily main audit, the free stand-in for branch protection on private Free.
import { describe, expect, it } from 'vitest';
import { REQUIRED, TITLE, failedMovedRuns, issueBody, movedFiles, problemsFor } from './main-audit.mjs';

const pr = (number, head, merged = true, base = 'main') => ({ number, head: { sha: head }, base: { ref: base }, merged_at: merged ? '2027-01-15T10:00:00Z' : null });
const run = (name, conclusion, started_at = '2027-01-15T09:00:00Z') => ({ name, conclusion, status: 'completed', started_at });
const green = (head) => ({ [head]: REQUIRED.map((n) => run(n, 'success')) });

describe('CI-PRIVATE main audit', () => {
  it('passes a merge whose pull request passed both required checks', () => {
    expect(problemsFor({ sha: 'aaaaaaa1' }, [pr(7, 'h1')], green('h1'))).toEqual([]);
  });
  it('flags a failed Database gate or CI on the last head', () => {
    const checks = { h1: [run('Database gate', 'failure'), run('Type check, lint, test, build', 'success')] };
    expect(problemsFor({ sha: 'aaaaaaa1' }, [pr(7, 'h1')], checks)).toEqual(['#7 (aaaaaaa): "Database gate" was failure on its last head h1']);
  });
  it('flags a required check that never ran', () => {
    const checks = { h1: [run('Database gate', 'success')] };
    expect(problemsFor({ sha: 'aaaaaaa1' }, [pr(7, 'h1')], checks)).toEqual(['#7 (aaaaaaa): "Type check, lint, test, build" never ran on its last head h1']);
  });
  it('lets a passing re-run replace a failed attempt, but not the other way round', () => {
    const rerunGreen = { h1: [run('Database gate', 'failure', '2027-01-15T09:00:00Z'), run('Database gate', 'success', '2027-01-15T09:30:00Z'), run('Type check, lint, test, build', 'success')] };
    expect(problemsFor({ sha: 'a' }, [pr(7, 'h1')], rerunGreen)).toEqual([]);
    const rerunRed = { h1: [run('Database gate', 'success', '2027-01-15T09:00:00Z'), run('Database gate', 'failure', '2027-01-15T09:30:00Z'), run('Type check, lint, test, build', 'success')] };
    expect(problemsFor({ sha: 'a' }, [pr(7, 'h1')], rerunRed)).toHaveLength(1);
  });
  it('flags a commit that reached main without a merged pull request', () => {
    expect(problemsFor({ sha: 'bbbbbbb2' }, [], {})).toEqual(['bbbbbbb reached main without a merged pull request']);
    expect(problemsFor({ sha: 'bbbbbbb2' }, [pr(8, 'h2', false)], green('h2'))).toEqual(['bbbbbbb reached main without a merged pull request']);
    expect(problemsFor({ sha: 'bbbbbbb2' }, [pr(8, 'h2', true, 'other')], green('h2'))).toEqual(['bbbbbbb reached main without a merged pull request']);
  });
  it("checks the two checks branch protection would require", () => {
    expect(REQUIRED).toEqual(['Database gate', 'Type check, lint, test, build']);
  });
  it('writes one issue that tells Muheez which merges and what to do', () => {
    const body = issueBody(['#7 (aaaaaaa): "Database gate" was failure on its last head h1'], '2027-01-15T05:10:00Z');
    expect(body).toMatch(/^@muheezokunade: since 2027-01-15T05:10:00Z, these merges to `main` skipped a required check, or a check that now runs after the merge failed:/);
    expect(body).toContain('- #7 (aaaaaaa): "Database gate" was failure');
    expect(body).toMatch(/fix forward in a new pull request/);
    expect(TITLE).toBe('Main audit: a merge to main skipped a required check');
  });
  it('reports a failed run on main of a check private mode moved after the merge', () => {
    const moved = movedFiles({ 'f11-abuse.yml': 'name: x\n# CI-PRIVATE: gate on main\njobs:', 'ci.yml': 'name: CI', 'e2e-local.yml': 'x' });
    expect(moved).toEqual(['e2e-local.yml', 'f11-abuse.yml']);
    const r = (path, conclusion, head_branch = 'main', event = 'workflow_dispatch') => ({ path: `.github/workflows/${path}`, name: path, conclusion, status: 'completed', head_branch, head_sha: 'ccccccc3', event, html_url: `https://x/${path}` });
    const out = failedMovedRuns([r('f11-abuse.yml', 'failure'), r('f11-abuse.yml', 'success'), r('ci.yml', 'failure'), r('e2e-local.yml', 'timed_out', 'main', 'schedule'), r('f11-abuse.yml', 'failure', 'other')], moved);
    expect(out).toEqual([
      'f11-abuse.yml failed on main (ccccccc, workflow_dispatch): https://x/f11-abuse.yml',
      'e2e-local.yml failed on main (ccccccc, schedule): https://x/e2e-local.yml',
    ]);
  });
});
