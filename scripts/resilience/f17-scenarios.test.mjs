// @vitest-environment node
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const modulePath = './scenarios.mjs';
const absent = async () => { throw new Error('F-17 local resilience harness is absent'); };
const cases = existsSync(new URL(modulePath, import.meta.url))
  ? await import(/* @vite-ignore */ modulePath)
  : { filesWhenDbDrops: absent, notificationWhenDbDrops: absent, paymentSweepOutageScenario: absent, denyUnknownFakeRequest: absent };

describe('F-17 local deterministic resilience harness', () => {
  it('F-17: a DB outage leaves files storage untouched and flags the existing health signal', async () => {
    expect(await cases.filesWhenDbDrops()).toEqual({ status: 200, dbKey: false, storageTouched: 0 });
  });

  it('F-17: notification claim transport drops without pushing or recording delivery', async () => {
    expect(await cases.notificationWhenDbDrops()).toEqual({ rejected: true, claimAttempts: 1, pushes: 0, reports: 0 });
  });

  it('F-17: processor outage preserves the unapplied synthetic payment', async () => {
    const result = await cases.paymentSweepOutageScenario();
    expect(result.outage).toEqual({ applied: 0, writes: 0, stillPending: true });
  });

  it('F-17: after mock processor recovery the same synthetic payment applies once', async () => {
    const result = await cases.paymentSweepOutageScenario();
    expect(result.recovered).toEqual({ applied: 1, replayApplied: 0, totalWrites: 1 });
  });

  it('F-17: unexpected or non-fixture network addresses cannot leave the harness', async () => {
    await expect(cases.denyUnknownFakeRequest()).rejects.toThrow('F-17 blocked unexpected fake request');
  });
});

describe('F-17 recovery after interruption', () => {
  it('refuses a stale session before storage access and recovers on renewed credentials', async () => {
    expect(await cases.expiredSession()).toEqual({ statuses: [401, 200], signedFor: ['renewed'] });
  });

  it('reports one failed tick and retries only the ambiguous batch after the ten-minute lease', async () => {
    // F-02: 48 single-device reminders a run; the third run's batch report is lost.
    expect(await cases.interruptedSender()).toEqual({
      claimed: [...Array(8).fill(48), 17, 0, 0, 0, 48], acknowledged: 401, stranded: 0, pushed: 401,
      rejectedAt: 2, repeats: Array.from({ length: 48 }, (_, i) => ({ tag: String(96 + i), minute: 12 })),
    });
  });
});
