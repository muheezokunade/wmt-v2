import test from 'node:test';
import assert from 'node:assert/strict';
import { reportCheck } from './report-check.mjs';
function fake() {
  const issues = [], notes = new Map();
  return { issues, notes, list: async () => issues, comments: async n => notes.get(n) ?? [],
    create: async obj => { const issue = { ...obj, number: issues.length+1, state:'open' }; issues.push(issue); return issue; },
    comment: async (n,body) => { const list = notes.get(n) ?? []; list.push({body}); notes.set(n,list); },
    close: async n => { issues.find(i=>i.number===n).state='closed'; },
  };
}
const event = (id, conclusion='failure', extra={}) => ({
  branch:'main',event:'push',domain:'scale',workflow:'CI',job:'Type check, lint, test, build',
  runId:id,attempt:1,jobId:id,completedAt:new Date(1760000000000+id*1000).toISOString(),
  url:'https://github.com/muheezokunade/wmt-v2/actions/runs/'+id,conclusion,firstFailure:'Step 4: Unit tests',...extra,
});
test('AP-06: one failure opens, three repeat failures comment, pass closes',async()=>{
  const api=fake();
  assert.equal(await reportCheck(api,event(1)),'opened');
  for(const n of [2,3,4]) assert.equal(await reportCheck(api,event(n)),'commented');
  assert.equal(api.issues.length,1);
  assert.equal(api.notes.get(1).length,3);
  assert.deepEqual(api.issues[0].labels,['check-failure','domain:scale']);
  assert.equal(await reportCheck(api,event(5,'success')),'closed');
  assert.equal(api.issues[0].state,'closed');
  assert.equal(api.notes.get(1).length,4);
  assert.equal(await reportCheck(api,event(5,'success')),'duplicate-event');
  assert.equal(await reportCheck(api,event(4)),'duplicate-event');
  assert.equal(await reportCheck(api,event(6)),'opened');
  assert.equal(api.issues.filter(i=>i.state==='open').length,1);
});
test('AP-06: rejects PR events and wrong repo URLs, ignores skipped jobs and old passes',async()=>{
  const api=fake();
  await assert.rejects(reportCheck(api,event(1,'failure',{event:'pull_request'})));
  await assert.rejects(reportCheck(api,event(1,'failure',{url:'https://evil.test'})));
  assert.equal(await reportCheck(api,event(1,'skipped')),'ignored');
  await reportCheck(api,event(3));
  assert.equal(await reportCheck(api,event(2,'success')),'stale-event');
  assert.equal(api.issues[0].state,'open');
});
test('AP-06: unrelated issue with same title is never modified',async()=>{
  const api=fake();
  api.issues.push({number:1,title:'[check] CI / Type check, lint, test, build',body:'human',state:'open'});
  await reportCheck(api,event(1));
  assert.equal(api.issues[0].body,'human');
  assert.equal(api.issues.length,2);
});

for (const [conclusion, name, withOnlySkipped] of [
  ['failure', 'completed job failure routes to jobs'],
  ['startup_failure', 'startup failure with no completed jobs routes to jobs'],
  ['startup_failure', 'startup failure with only skipped jobs routes to jobs', true],
  ['success', 'successful rerun closes an earlier startup incident'],
  ['cancelled', 'cancelled run with no completed jobs creates no incident'],
]) test('AP-06: ' + name, async t => {
  const { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const { spawnSync } = await import('node:child_process');
  const workflow = readFileSync(new URL('../../.github/workflows/ap06-report.yml', import.meta.url), 'utf8');
  const dir = mkdtempSync(join(tmpdir(), 'ap06-job-health-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const payload = join(dir, 'event.json');
  const preload = join(dir, 'mock-api.mjs');
  const log = join(dir, 'incident.json');
  const repo = 'muheezokunade/wmt-v2';
  const jobUrl = 'https://github.com/' + repo + '/actions/runs/123/job/124';
  writeFileSync(payload, JSON.stringify({
    repository: { full_name: repo },
    workflow_run: { name:'Job health', id:123, run_attempt:1, event:'schedule',
      head_branch:'main', head_repository:{ full_name:repo }, conclusion,
      updated_at:'2026-12-13T12:00:00Z', html_url:'https://github.com/' + repo + '/actions/runs/123' },
  }));
  const jobs = withOnlySkipped ? [{id:124,name:'Skipped setup',completed_at:'2026-12-13T12:00:00Z',
    html_url:jobUrl,conclusion:'skipped'}] : conclusion !== 'failure' ? [] : [{
    id:124, name:'Retry and stability', completed_at:'2026-12-13T12:00:00Z',
    html_url:jobUrl, conclusion:'failure',
    steps:[{name:'Read job expectations',number:3,conclusion:'failure'}],
  }];
  writeFileSync(preload, `
    import { writeFileSync } from 'node:fs';
    globalThis.fetch = async (url, options) => {
      if (!url.startsWith(${JSON.stringify('https://api.github.com/repos/' + repo + '/')})) {
        throw new Error('Unexpected mocked destination');
      }
      if (url.includes('/attempts/1/jobs?')) return Response.json({jobs:${JSON.stringify(jobs)}});
      if (url.includes('/issues?')) return Response.json(${JSON.stringify(conclusion === 'success' ? [{
        title:'[check] Job health / Workflow startup', body:'<!-- ap06-managed -->', number:1, state:'open',
      }] : [])});
      if (url.includes('/issues/1/comments?')) return Response.json([]);
      if (url.endsWith('/issues/1/comments') && options.method === 'POST') return Response.json({});
      if (url.endsWith('/issues/1') && options.method === 'PATCH') {
        writeFileSync(${JSON.stringify(log)}, options.body);
        return Response.json({});
      }
      if (url.endsWith('/issues') && options.method === 'POST') {
        writeFileSync(${JSON.stringify(log)}, options.body);
        return Response.json({ number:1 },{status:201});
      }
      throw new Error('Unexpected mocked API operation');
    };
  `);
  const result = spawnSync(process.execPath,
    ['--import',preload,fileURLToPath(new URL('./report-workflow.mjs',import.meta.url))],
    { env:{GITHUB_TOKEN:'local-fixture',GITHUB_REPOSITORY:repo,GITHUB_EVENT_PATH:payload},encoding:'utf8',timeout:5000 });
  assert.equal(result.status,0,result.stderr);
  assert.match(workflow, /workflows:\s*\[[^\n]*\bJob health(?=,|\])/);
  if (conclusion === 'cancelled') return assert.equal(existsSync(log),false);
  const issue=JSON.parse(readFileSync(log,'utf8'));
  if (conclusion === 'success') return assert.deepEqual(issue,{state:'closed',state_reason:'completed'});
  const startup = conclusion === 'startup_failure';
  assert.deepEqual(issue.labels,['check-failure','domain:jobs']);
  assert.equal(issue.title,startup?'[check] Job health / Workflow startup':'[check] Job health / Retry and stability');
  assert.match(issue.body,startup?/No completed failing jobs reported/:/First failing step: Step 3: Read job expectations/);
});

test('F-07: a new check-failure issue is assigned to Muheez, so GitHub emails him', async () => {
  const api = fake();
  assert.equal(await reportCheck(api, event(1)), 'opened');
  assert.deepEqual(api.issues[0].assignees, ['muheezokunade']);
});

for (const outcome of ['failure', 'success']) test('F-07: the manual alert drill ' +
  (outcome === 'failure' ? 'opens an issue assigned to Muheez' : 'passing closes its issue'), async t => {
  const { readFileSync, writeFileSync, mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const { spawnSync } = await import('node:child_process');
  const report = readFileSync(new URL('../../.github/workflows/ap06-report.yml', import.meta.url), 'utf8');
  assert.match(report, /workflows:\s*\[[^\n]*\bAlert drill(?=,|\])/, 'ap06-report.yml watches the Alert drill');
  const drill = readFileSync(new URL('../../.github/workflows/alert-drill.yml', import.meta.url), 'utf8');
  assert.match(drill, /^name: Alert drill$/m);
  assert.match(drill, /^on:\n  workflow_dispatch:\n/m, 'the drill runs only by hand');
  assert.doesNotMatch(drill, /secrets\.|SUPABASE_|STAGING_/, 'the drill uses no secrets and no staging');
  const dir = mkdtempSync(join(tmpdir(), 'f07-drill-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const payload = join(dir, 'event.json'), preload = join(dir, 'mock-api.mjs'), log = join(dir, 'issue.json');
  const repo = 'muheezokunade/wmt-v2';
  writeFileSync(payload, JSON.stringify({ repository: { full_name: repo }, workflow_run: {
    name: 'Alert drill', id: 900, run_attempt: 1, event: 'workflow_dispatch', head_branch: 'main',
    head_repository: { full_name: repo }, conclusion: outcome, updated_at: '2026-12-15T12:00:00Z',
    html_url: 'https://github.com/' + repo + '/actions/runs/900' } }));
  const job = { id: 901, name: 'Alert drill', completed_at: '2026-12-15T12:00:00Z', conclusion: outcome,
    html_url: 'https://github.com/' + repo + '/actions/runs/900/job/901',
    steps: outcome === 'failure' ? [{ name: 'Drill outcome', number: 2, conclusion: 'failure' }] : [] };
  const open = outcome === 'success' ? [{ title: '[check] Alert drill / Alert drill', number: 1, state: 'open',
    body: '<!-- ap06-managed -->\n<!-- ap06-at:2026-12-15T11:00:00.000Z -->' }] : [];
  writeFileSync(preload, `
    import { writeFileSync } from 'node:fs';
    globalThis.fetch = async (url, options) => {
      if (!url.startsWith(${JSON.stringify('https://api.github.com/repos/' + repo + '/')})) throw new Error('Unexpected destination');
      if (url.includes('/attempts/1/jobs?')) return Response.json({ jobs: [${JSON.stringify(job)}] });
      if (url.includes('/issues?')) return Response.json(${JSON.stringify(open)});
      if (url.includes('/issues/1/comments?')) return Response.json([]);
      if (url.endsWith('/issues/1/comments') && options.method === 'POST') return Response.json({});
      if ((url.endsWith('/issues/1') && options.method === 'PATCH') || (url.endsWith('/issues') && options.method === 'POST')) {
        writeFileSync(${JSON.stringify(log)}, options.body);
        return Response.json({ number: 1 }, { status: 201 });
      }
      throw new Error('Unexpected mocked API operation');
    };
  `);
  const result = spawnSync(process.execPath, ['--import', preload, fileURLToPath(new URL('./report-workflow.mjs', import.meta.url))],
    { env: { GITHUB_TOKEN: 'local-fixture', GITHUB_REPOSITORY: repo, GITHUB_EVENT_PATH: payload }, encoding: 'utf8', timeout: 5000 });
  assert.equal(result.status, 0, result.stderr);
  const issue = JSON.parse(readFileSync(log, 'utf8'));
  if (outcome === 'success') return assert.deepEqual(issue, { state: 'closed', state_reason: 'completed' });
  assert.equal(issue.title, '[check] Alert drill / Alert drill');
  assert.deepEqual(issue.labels, ['check-failure', 'domain:jobs']);
  assert.deepEqual(issue.assignees, ['muheezokunade']);
  assert.match(issue.body, /First failing step: Step 2: Drill outcome/);
});
