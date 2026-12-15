// AP-06: only main-branch check results can create/update an incident.
// Adapter intentionally separates the issue API from the policy for offline tests.
export const DOMAINS = new Set(['scale','jobs','payments','security']);
// F-07: every new incident is assigned to Muheez, so GitHub emails him the moment it opens.
export const ASSIGNEES = ['muheezokunade'];
const failures = new Set(['failure','timed_out','action_required','startup_failure','stale']);
const safe = (value, max = 150) => String(value ?? '').replace(/[\r\n<>]/g, ' ').trim().slice(0, max);
const stamp = (event) => '<!-- ap06-event:' + event.runId + ':' + event.attempt + ':' + event.jobId + ':' + event.conclusion + ' -->';
const valid = (e) => e.branch === 'main' && ['push','schedule','workflow_dispatch'].includes(e.event) &&
  DOMAINS.has(e.domain) && /^[0-9]+$/.test(String(e.runId)) && /^[0-9]+$/.test(String(e.attempt)) &&
  /^[0-9]+$/.test(String(e.jobId)) && Number.isFinite(Date.parse(e.completedAt)) &&
  /^https:\/\/github\.com\/muheezokunade\/wmt-v2\/actions\/runs\/[0-9]+(?:\/job\/[0-9]+)?$/.test(e.url);
export function incidentTitle(event) {
  return '[check] ' + safe(event.workflow, 90) + ' / ' + safe(event.job, 140);
}
export async function reportCheck(api, e) {
  if (!valid(e)) throw new Error('Invalid main-branch check event');
  if (!failures.has(e.conclusion) && e.conclusion !== 'success') return 'ignored';
  const title = incidentTitle(e);
  const marker = stamp(e);
  const managed = '<!-- ap06-managed -->';
  const at = '<!-- ap06-at:' + new Date(e.completedAt).toISOString() + ' -->';
  const line = 'Run: ' + e.url + '\nResult: ' + e.conclusion + '\nFirst failing step: ' +
    (e.conclusion === 'success' ? 'none' : safe(e.firstFailure || 'No failed step recorded', 240));
  const body = managed + '\n' + marker + '\n' + at + '\n' + line;
  const matches = (await api.list()).filter(i => i.title === title && !i.pull_request &&
    i.body?.includes(managed));
  const opens = matches.filter(i => i.state === 'open');
  if (opens.length > 1) throw new Error('Duplicate managed issues require reviewer reconciliation: ' + title);
  const issue = opens[0] ?? matches.sort((a,b) => b.number-a.number)[0];
  if (issue) {
    const comments = await api.comments(issue.number);
    const history = [issue.body ?? '', ...comments.map(c => c.body ?? '')];
    if (history.some(b => b.includes(marker))) {
      if (e.conclusion === 'success' && issue.state === 'open') {
        // A retry after a failed close can finish the operation, provided no newer failure arrived.
        const last = history.flatMap(b => [...b.matchAll(/<!-- ap06-at:([^ ]+) -->/g)].map(m => Date.parse(m[1]))).filter(Number.isFinite);
        if (!last.some(t => t > Date.parse(e.completedAt))) await api.close(issue.number);
      }
      return 'duplicate-event';
    }
    const latest = Math.max(...history.flatMap(b => [...b.matchAll(/<!-- ap06-at:([^ ]+) -->/g)].map(m => Date.parse(m[1]))).filter(Number.isFinite));
    if (latest > Date.parse(e.completedAt)) return 'stale-event';
    if (issue.state === 'open') {
      await api.comment(issue.number, body);
      if (e.conclusion === 'success') { await api.close(issue.number); return 'closed'; }
      return 'commented';
    }
  }
  if (e.conclusion === 'success') return 'already-passing';
  await api.create({ title, body, labels: ['check-failure', 'domain:' + e.domain], assignees: [...ASSIGNEES] });
  return 'opened';
}
