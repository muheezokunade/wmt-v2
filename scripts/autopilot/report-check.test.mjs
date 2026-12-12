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
