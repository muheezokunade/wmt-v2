import http from 'k6/http';
import { check } from 'k6';
import { Trend } from 'k6/metrics';
import exec from 'k6/execution';

const today = new Trend('today_ms', true);
const tick = new Trend('tick_ms', true);
const phase = __ENV.PHASE;
export const options = {
  scenarios: { launch: { executor: 'per-vu-iterations', vus: 1000, iterations: 1, maxDuration: '4m' } },
  thresholds: { checks: ['rate==1'], iterations: ['count==1000'], http_req_failed: ['rate==0'] },
  summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max'],
  maxRedirects: 0,
};

export default function () {
  const id = exec.vu.idInTest;
  const request = op => ['POST', 'http://127.0.0.1:18080/' + op + '/' + id, null,
    { tags: { name: op }, redirects: 0 }];
  if (phase === 'before') {
    const read = http.post(...request('today').slice(1));
    today.add(read.timings.duration);
    check(read, { 'Today loaded': r => r.body === 'today' });
    const write = http.post(...request('tick').slice(1));
    tick.add(write.timings.duration);
    check(write, { 'one tick recorded': r => r.body === 'tick' });
  } else if (phase === 'lock') {
    if (id <= 200) {
      check(http.post(...request('sync').slice(1)), { 'offline eighth tick accepted': r => r.body === 'sync' });
    }
    check(http.post(...request('locked').slice(1)), { 'late ticks refused': r => r.body === 'day_locked' });
  } else {
    if (id > 900) {
      const outcomes = http.batch([request('reflection_note'), request('donation')]).map(r => r.body).sort();
      check(outcomes, { 'both attempts completed': values => values.every(v => v === 'charged' || v === 'not_enough_coins') });
    }
    const read = http.post(...request('after').slice(1));
    check(read, { 'Today after lock': r => r.body === 'after' });
  }
}
