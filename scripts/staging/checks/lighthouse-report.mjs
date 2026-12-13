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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const reports = routes.map((_, index) => JSON.parse(readFileSync(process.argv[2] + '/' + index + '.json', 'utf8')));
  console.log(buildReport(reports));
}
