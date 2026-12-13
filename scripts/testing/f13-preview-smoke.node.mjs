import assert from 'node:assert/strict';
import test from 'node:test';

let api;
try {
  api = await import('../preview-smoke.mjs');
} catch (error) {
  if (error?.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  const absent = async () => { throw new Error('F-13 preview smoke gate is absent'); };
  api = { smokePreview: absent };
}
const origin = 'https://a1b2c3d4.wmt-v2.pages.dev';
const html = '<!doctype html><div id="root"></div><script type="module" src="/assets/main-123.js"></script>';
const ok = (content, type) => new Response(content,{ status:200,headers:{'Content-Type':type} });
const normal = (url) => String(url).endsWith('.js') ? ok('export {};','text/javascript') : ok(html,'text/html');

test('F-13: a healthy synthetic preview serves HTML and a bundled asset',async () => {
  const hits = [];
  await api.smokePreview(origin, async (url,options) => { hits.push([String(url),options.redirect]); return normal(url); });
  assert.deepEqual(hits.map(([url])=>new URL(url).pathname),['/','/today','/assets/main-123.js']);
  assert.ok(hits.every(([,redirect])=>redirect==='manual'));
});

test('F-13: production-shaped or tampered preview URL is rejected before any request',async () => {
  for (const bad of ['https://wmt-v2.pages.dev','https://irrelevant.example.test','http://a1b2c3d4.wmt-v2.pages.dev',
    'https://a1b2c3d4.wmt-v2.pages.dev@irrelevant.example.test','https://a1b2c3d4.wmt-v2.pages.dev:8443']) {
    await assert.rejects(api.smokePreview(bad,()=>{ throw new Error('request occurred'); }),/immutable WMT staging preview/);
  }
});

test('F-13: a redirect or an unavailable public route fails smoke',async () => {
  await assert.rejects(api.smokePreview(origin,async ()=>new Response('',{status:302,headers:{Location:'https://wmt-v2.pages.dev'}})),/HTTP 302/);
  await assert.rejects(api.smokePreview(origin,async url=>String(url).endsWith('/today')?new Response('',{status:503}):normal(url)),/HTTP 503/);
});

test('F-13: HTML returned in place of a JavaScript asset fails smoke',async () => {
  await assert.rejects(api.smokePreview(origin,async ()=>ok(html,'text/html')),/JavaScript asset/);
});

test('F-13: staging capability switches are independent and fail closed on a typo',() => {
  assert.deepEqual(api.enabledStagingCapabilities(''),['files','payments','reader','registration']);
  assert.deepEqual(api.enabledStagingCapabilities(' payments, reader, payments '),['files','registration']);
  assert.throws(()=>api.enabledStagingCapabilities('unknown'),/Unknown staging capability/);
});
