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

function describe(audit) {
  return esc(audit.title) + (audit.displayValue ? ' (' + esc(audit.displayValue) + ')' : '');
}

export function buildReport(reports) {
  const lines = ['### G-14 Lighthouse mobile report', '',
    'Staging-test · simulated mobile throttling · cold browser per page', '',
    '| Page | Performance | Accessibility | Best practices | SEO |',
    '| --- | ---: | ---: | ---: | ---: |'];
  const findings = [];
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
    lines.push('| ' + route + ' | ' + scores.join(' | ') + ' |');
  }
  return [...lines, '', ...findings].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const reports = routes.map((_, index) => JSON.parse(readFileSync(process.argv[2] + '/' + index + '.json', 'utf8')));
  console.log(buildReport(reports));
}
