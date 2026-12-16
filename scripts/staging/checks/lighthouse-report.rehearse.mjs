import { deepEqual, match, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { buildReport } from './lighthouse-report.mjs';

const urls = ['/', '/about', '/how-it-works', '/rules', '/join/2027'];
function reports() {
  return urls.map((url, index) => ({
    finalDisplayedUrl: 'https://staging-test.wmt-v2.pages.dev' + url,
    configSettings: { formFactor: 'mobile' },
    categories: {
      performance: { score: index ? 0.95 : 0.82, title: 'Performance', auditRefs: [{ id: 'lcp', weight: 25 }, { id: 'images', weight: 0 }] },
      accessibility: { score: 1 }, 'best-practices': { score: 0.92 }, seo: { score: 0.96 },
    },
    audits: {
      lcp: { score: 0.5, title: 'Largest Contentful Paint', displayValue: '4.0 s' },
      images: { score: 0.5, title: 'Improve image delivery', metricSavings: { LCP: 320 } },
    },
  }));
}
test('reports all pages and identifies weighted failures plus observed savings', () => {
  const report = buildReport(reports());
  deepEqual(report.split('\n').filter((line) => line.startsWith('| /')).length, 5);
  match(report, /\| \/ \| 82 \| 100 \| 92 \| 96 \|/);
  match(report, /Largest Contentful Paint \(4.0 s\).*Improve image delivery.*320 ms/);
});
test('refuses a desktop audit or a different origin', () => {
  const invalid = reports();
  invalid[0].configSettings.formFactor = 'desktop';
  throws(() => buildReport(invalid), /expected mobile staging page/);
  invalid[0].configSettings.formFactor = 'mobile';
  invalid[0].finalDisplayedUrl = 'https://example.test/';
  throws(() => buildReport(invalid), /expected mobile staging page/);
});

test('projects production SEO only for confirmed staging noindex, not broken robots', () => {
  const sample = reports();
  for (const report of sample) {
    report.categories.seo = { score: 0.5, title: 'SEO', auditRefs: [
      { id: 'is-crawlable', weight: 4 }, { id: 'robots-txt', weight: 1 }, { id: 'title', weight: 5 },
    ] };
    report.audits['is-crawlable'] = { score: 0, title: 'Indexing blocked', details: { items: [{ source: 'X-Robots-Tag: noindex' }] } };
    report.audits['robots-txt'] = { score: 0, title: 'Invalid robots.txt' };
    report.audits.title = { score: 1, title: 'Document title' };
  }
  match(buildReport(sample), /expected production SEO 90\/100 — staging-only noindex/);
  match(buildReport(sample), /Invalid robots.txt/);
  sample[0].audits['is-crawlable'].details.items.push({ source: 'unexplained blocking rule' });
  match(buildReport(sample), /\/\: expected production SEO 50\/100 — no staging-only adjustment/);
});

test('projects 100 for a Lighthouse robots meta node as the sole SEO failure', () => {
  const sample = reports();
  for (const report of sample) {
    report.categories.seo = { score: 0.66, title: 'SEO', auditRefs: [
      { id: 'is-crawlable', weight: 5 }, { id: 'title', weight: 10 },
    ] };
    report.audits.title = { score: 1 };
    report.audits['is-crawlable'] = { score: 0, title: 'Blocked', details: { items: [
      { source: { type: 'node', snippet: '<meta name="robots" content="noindex" />' } },
      { source: "x-robots-tag: noindex" },
    ] } };
  }
  match(buildReport(sample), /expected production SEO 100\/100 — staging-only noindex/);
});

test('home samples include the first slow run, independent medians and safe task attribution', async () => {
  const { homeSummary } = await import('./lighthouse-report.mjs');
  const samples = [77, 98, 96].map((score, i) => {
    const r = reports()[0];
    r.categories.performance.score = score / 100;
    r.audits['total-blocking-time'] = { numericValue: [1110, 60, 10][i] };
    r.audits['long-tasks'] = { details: { items: [
      { url: r.finalDisplayedUrl + 'assets/monitoringSdk-abcdefgh.js?private=hidden', duration: 110 },
      { url: 'https://example.org/private', duration: 250 },
    ] } };
    return r;
  });
  const origin = 'https://staging-test.wmt-v2.pages.dev';
  const summary = homeSummary(origin, samples);
  match(summary, /77.*1110/);
  match(summary, /Median.*96.*60/);
  match(summary, /monitoringSdk.*110/);
  deepEqual(summary.includes('private'), false);
  throws(() => homeSummary(origin, samples.slice(1)), /three/);
  samples[2].finalDisplayedUrl = 'https://example.org/';
  throws(() => homeSummary(origin, samples), /mobile home/);
});
