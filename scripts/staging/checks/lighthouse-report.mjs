import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const origin = 'https://staging-test.wmt-v2.pages.dev';
const routes = ['/', '/about', '/how-it-works', '/rules', '/join/2027'];
const categories = ['performance', 'accessibility', 'best-practices', 'seo'];
const esc = (value) => String(value).replace(/[\r\n]+/g, ' ').replaceAll('|', '\\|');

function failedAudits(report, category) {
  return category.auditRefs
    .map(({ id, weight }) => ({ audit: report.audits[id], weight }))
    .filter(({ audit }) => typeof audit?.score === 'number' && audit.score < 1)
    .sort((a, b) => b.weight * (1 - b.audit.score) - a.weight * (1 - a.audit.score));
}

// Only discount the known staging noindex audit when Lighthouse actually reports
// noindex as the sole cause. Never discount robots.txt failures or other SEO issues.
function stagingNoindex(report) {
  const audit = report.audits['is-crawlable'];
  const items = audit?.details?.items;
  return audit?.score === 0 && Array.isArray(items) && items.length > 0 &&
    items.every(({ source }) => {
      if (typeof source === 'string') return /^x-robots-tag:.*\bnoindex\b/i.test(source);
      return source?.type === 'node' &&
        /^<meta name="(?:robots|googlebot)" content="[^"]*\bnoindex\b/i.test(source.snippet);
    });
}
function productionSeo(report) {
  const refs = report.categories.seo.auditRefs;
  if (!Array.isArray(refs)) return null;
  const adjusted = stagingNoindex(report);
  let total = 0, earned = 0;
  for (const { id, weight } of refs) {
    const score = report.audits[id]?.score;
    if (!(weight > 0) || typeof score !== 'number') continue;
    total += weight;
    earned += weight * (adjusted && id === 'is-crawlable' ? 1 : score);
  }
  return total ? Math.round(100 * earned / total) : null;
}

function describe(audit) {
  return esc(audit.title) + (audit.displayValue ? ' (' + esc(audit.displayValue) + ')' : '');
}

export function buildReport(reports) {
  const lines = ['### G-14 Lighthouse mobile report', '',
    'Staging-test · simulated mobile throttling · cold browser per page', '',
    '| Page | Performance | Accessibility | Best practices | SEO |',
    '| --- | ---: | ---: | ---: | ---: |'];
  const findings = [];
  const projections = [];
  for (const [index, route] of routes.entries()) {
    const report = reports[index];
    const expected = origin + route;
    if (report?.runtimeError || report?.finalDisplayedUrl !== expected || report.configSettings?.formFactor !== 'mobile') {
      throw new Error('Audit did not complete on the expected mobile staging page ' + route);
    }
    const scores = categories.map((key) => {
      const category = report.categories?.[key];
      if (typeof category?.score !== 'number') throw new Error('Missing ' + key + ' score for ' + route);
      const score = Math.round(category.score * 100);
      if (score < 90) {
        const failed = failedAudits(report, category);
        const causes = failed.filter(({ weight }) => weight > 0).slice(0, 3).map(({ audit }) => describe(audit));
        const opportunities = failed.filter(({ weight }) => weight === 0)
          .map(({ audit }) => ({ audit, saving: audit.metricSavings?.LCP ?? audit.details?.overallSavingsMs ?? 0 }))
          .filter(({ saving }) => saving > 0).sort((a, b) => b.saving - a.saving).slice(0, 2)
          .map(({ audit, saving }) => describe(audit) + ' (estimated ' + Math.round(saving) + ' ms saving)');
        findings.push('- ' + route + ' · ' + esc(category.title) + ' ' + score + ' — ' +
          (causes.join('; ') || 'No scored audit detail returned') +
          (opportunities.length ? '. Opportunities: ' + opportunities.join('; ') : ''));
      }
      return score;
    });
    const projected = productionSeo(report);
    const onlyNoindex = stagingNoindex(report);
    projections.push('- ' + route + ': expected production SEO ' +
      (projected === null ? 'unavailable (no weighted audit detail)' : projected + '/100') +
      (onlyNoindex ? ' — staging-only noindex (is-crawlable); all other audits unchanged.' :
        ' — no staging-only adjustment supported by audit detail.'));
    lines.push('| ' + route + ' | ' + scores.join(' | ') + ' |');
  }
  return [...lines, '', ...findings, '', '**Expected production SEO (estimate, not a production audit):**', ...projections].join('\n');
}

// Raw Lighthouse URLs may carry private query strings. Only emit known bundle families.
function taskSource(url, base) {
  if (url === base + '/') return 'document';
  if (typeof url !== 'string' || !url.startsWith(base + '/assets/')) return 'other/unattributed';
  return /^\/assets\/(index|Landing|monitoringSdk|App)-[\w-]+\.js(?:[?#]|$)/.exec(url.slice(base.length))?.[1] ?? 'other bundle';
}

export function homeSummary(base, samples) {
  if (samples.length !== 3) throw new Error('Expected three home reports');
  const lines = ['### Home samples · ' + base, '',
    '| Sample | Performance | TBT (ms) | CPU benchmark | Longest tasks (ms) |',
    '| --- | ---: | ---: | ---: | --- |'];
  const scores = [], times = [];
  for (const [index, r] of samples.entries()) {
    const score = r.categories?.performance?.score;
    const tbt = r.audits?.['total-blocking-time']?.numericValue;
    if (r.runtimeError || r.finalDisplayedUrl !== base + '/' || r.configSettings?.formFactor !== 'mobile' ||
        !Number.isFinite(score) || !Number.isFinite(tbt)) throw new Error('Invalid mobile home report');
    scores.push(Math.round(score * 100));
    times.push(Math.round(tbt));
    const tasks = (r.audits['long-tasks']?.details?.items ?? [])
      .filter(task => Number.isFinite(task.duration))
      .sort((a, b) => b.duration - a.duration).slice(0, 5)
      .map(task => taskSource(task.url, base) + ' ' + Math.round(task.duration));
    const cpu = r.environment?.benchmarkIndex;
    lines.push(['', index + 1, scores[index], times[index], Number.isFinite(cpu) ? Math.round(cpu) : '—',
      tasks.join(', ') || '—', ''].join(' | ').trim());
  }
  const median = values => values.sort((a, b) => a - b)[1];
  lines.push('| Median | ' + median(scores) + ' | ' + median(times) + ' | | |');
  return lines.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const reports = routes.map((_, index) => JSON.parse(readFileSync(process.argv[2] + '/' + index + '.json', 'utf8')));
  console.log(buildReport(reports));
  for (const [label, base] of [['staging', origin], ['preview', process.argv[3]]]) {
    if (!base) continue;
    const samples = [0, 1, 2].map(i => JSON.parse(readFileSync(process.argv[2] + '/' + label + i + '.json', 'utf8')));
    console.log('\n' + homeSummary(base, samples));
  }
}
