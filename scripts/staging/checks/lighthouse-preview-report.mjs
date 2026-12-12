import { readFileSync } from 'node:fs';
const [origin, dir] = process.argv.slice(2);
const paths = ['/', '/about', '/how-it-works', '/rules', '/join/2027'];
const categories = ['performance', 'accessibility', 'best-practices', 'seo'];
console.log('### G-14 mobile Lighthouse — staging PR preview\n');
console.log('| Page | Performance | Accessibility | Best practices | SEO | TBT (ms) |');
console.log('| --- | ---: | ---: | ---: | ---: | ---: |');
let home = 0;
for (const [i, path] of paths.entries()) {
  const r = JSON.parse(readFileSync(dir + '/' + i + '.json', 'utf8'));
  if (r.runtimeError || r.finalDisplayedUrl !== origin + path || r.configSettings?.formFactor !== 'mobile') {
    throw new Error('Unexpected Lighthouse result for ' + path);
  }
  const scores = categories.map(k => {
    if (typeof r.categories?.[k]?.score !== 'number') throw new Error('Missing ' + k + ' score');
    return Math.round(100 * r.categories[k].score);
  });
  const tbt = r.audits?.['total-blocking-time']?.numericValue;
  if (typeof tbt !== 'number') throw new Error('Missing TBT');
  if (i === 0) home = scores[0];
  console.log('| ' + path + ' | ' + scores.join(' | ') + ' | ' + Math.round(tbt) + ' |');
  if (i === 0) {
    const audits = ['mainthread-work-breakdown', 'bootup-time', 'long-tasks', 'largest-contentful-paint'];
    for (const id of audits) {
      const a = r.audits?.[id];
      if (a) console.error(id + ': ' + JSON.stringify({ value: a.displayValue, items: a.details?.items?.slice(0, 8) }));
    }
  }
}
if (home < 90) {
  console.error('Homepage performance did not reach 90: ' + home);
  process.exitCode = 1;
}
