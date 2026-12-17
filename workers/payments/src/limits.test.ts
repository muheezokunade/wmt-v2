// @vitest-environment node
// AP-08 (#296): the min, default and max of every payments claim size, checked against the budget.
import { describe, expect, it, vi } from 'vitest';
import { JOB_NAMES, SUBREQUEST_BUDGET, batchSize, bounds } from './limits';

describe('AP-08 (#296): bounded claim sizes', () => {
  it('AP-08: every job has a safe min, default and max', () => {
    expect(JOB_NAMES.sort()).toEqual(['renewals', 'retries', 'sweep']);
    for (const job of JOB_NAMES) {
      const b = bounds(job);
      expect(b.min).toBeGreaterThanOrEqual(1);
      expect(b.min).toBeLessThanOrEqual(b.default);
      expect(b.default).toBeLessThanOrEqual(b.max);
      // The max is the largest claim that fits, worst case, in one run.
      expect(b.fixed + b.max * b.perItem).toBeLessThanOrEqual(SUBREQUEST_BUDGET);
      expect(b.fixed + (b.max + 1) * b.perItem).toBeGreaterThan(SUBREQUEST_BUDGET);
    }
  });

  it('AP-08: no default went up (retries 20 to 15, renewals and sweep stay at 20)', () => {
    expect(JOB_NAMES.map((j) => [j, bounds(j).default])).toEqual([['renewals', 20], ['retries', 15], ['sweep', 20]]);
    expect(JOB_NAMES.map((j) => [j, bounds(j).max])).toEqual([['renewals', 23], ['retries', 15], ['sweep', 23]]);
  });

  it('AP-08: unset or blank uses the default, quietly', () => {
    const warn = vi.fn();
    expect(batchSize('sweep', {}, warn)).toBe(20);
    expect(batchSize('sweep', { SWEEP_BATCH_SIZE: ' ' }, warn)).toBe(20);
    expect(warn).not.toHaveBeenCalled();
  });

  it('AP-08: a value inside the bounds is used as is', () => {
    const warn = vi.fn();
    expect(batchSize('retries', { RETRIES_BATCH_SIZE: '7' }, warn)).toBe(7);
    expect(batchSize('renewals', { RENEWALS_BATCH_SIZE: '23' }, warn)).toBe(23);
    expect(warn).not.toHaveBeenCalled();
  });

  it('AP-08: a value outside the bounds is clamped, and logged', () => {
    const warn = vi.fn();
    expect(batchSize('retries', { RETRIES_BATCH_SIZE: '20' }, warn)).toBe(15);
    expect(batchSize('sweep', { SWEEP_BATCH_SIZE: '0' }, warn)).toBe(1);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(warn.mock.calls[0]?.[0]))).toMatchObject({ event: 'batch_size_clamped', variable: 'RETRIES_BATCH_SIZE', configured: 20, used: 15 });
  });

  it('AP-08: a value that isn\'t a whole number is ignored, and logged', () => {
    const warn = vi.fn();
    for (const bad of ['-3', '2.5', 'lots', '1e3']) expect(batchSize('renewals', { RENEWALS_BATCH_SIZE: bad }, warn)).toBe(20);
    expect(warn).toHaveBeenCalledTimes(4);
    expect(JSON.parse(String(warn.mock.calls[0]?.[0]))).toMatchObject({ event: 'batch_size_ignored', variable: 'RENEWALS_BATCH_SIZE', used: 20 });
  });
});
