import http from 'k6/http';
import { check } from 'k6';
import { Trend } from 'k6/metrics';
import exec from 'k6/execution';

const today = new Trend('today_ms', true);
const tick = new Trend('tick_ms', true);
const phase = __ENV.PHASE;
// L-02 phase 2: the 1,000 members arrive over SPREAD_MINUTES of real time instead of in one second.
// 'rush' rises from no arrivals at 22:30 to twice the average rate at the lock; 'even' is flat.
// Rates are rounded up, so a few spare iterations at the end find no member and send nothing.
const minutes = Number(__ENV.SPREAD_MINUTES || 0);
const spread = phase === 'spread';
function spreadScenario() {
  const common = { preAllocatedVUs: 50, maxVUs: 1000, timeUnit: '1m', gracefulStop: '2m' };
  if (__ENV.ARRIVALS === 'even') {
    return { executor: 'constant-arrival-rate', rate: Math.ceil(1000 / minutes) + 1, duration: minutes + 'm', ...common };
  }
  return { executor: 'ramping-arrival-rate', startRate: 0, stages: [{ target: Math.ceil(2000 / minutes) + 3, duration: minutes + 'm' }], ...common };
}
export const options = {
  scenarios: { launch: spread ? spreadScenario()
    : { executor: 'per-vu-iterations', vus: 1000, iterations: 1, maxDuration: '4m' } },
  thresholds: spread ? { checks: ['rate==1'], http_req_failed: ['rate==0'], dropped_iterations: ['count==0'] }
    : { checks: ['rate==1'], iterations: ['count==1000'], http_req_failed: ['rate==0'] },
  summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max'],
  maxRedirects: 0,
};

export default function () {
  const id = spread ? exec.scenario.iterationInTest + 1 : exec.vu.idInTest;
  if (id > 1000) return;
  const request = op => ['POST', 'http://127.0.0.1:18080/' + op + '/' + id, null,
    { tags: { name: op }, redirects: 0 }];
  if (phase === 'before' || spread) {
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
