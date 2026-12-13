import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { estimate, cardFee, table, sizes } from '../f15-budget.mjs';

test('F-15: the six paid scenarios reconcile by member and by expense', () => {
  assert.deepEqual(sizes, [1000,5000,10000,50000,100000,1000000]);
  for (const n of sizes) {
    let prior = 0;
    for (const factor of [1,2,10]) {
      const m = estimate(n, factor);
      assert.ok(m.total > prior);
      assert.equal(m.total, m.fixed + m.variable);
      assert.equal(m.perActive, m.total/n);
      assert.equal(m.perRegistered, m.total/(2*n));
      prior = m.total;
    }
  }
});
test('F-15: fixed prices and overages use documented allowances', () => {
  const beta = estimate(1000,1);
  assert.equal(beta.fixed,55);
  assert.equal(beta.variable,0);
  assert.equal(beta.r2GB,7.5);
  assert.equal(estimate(1000000,1).auth,2925);
  assert.equal(estimate(1000000,1).mailExtra,990);
});
test('F-15: domestic card fee includes the waiver and cap', () => {
  assert.equal(cardFee(2000),30);
  assert.equal(cardFee(2500),137.5);
  assert.equal(cardFee(5000),175);
  assert.equal(cardFee(200000),2000);
});
test('F-15: published numbers match the calculator', () => {
  assert.ok(readFileSync(new URL('../../docs/engineering/f15-cost.md',import.meta.url),'utf8').includes(table()));
});
