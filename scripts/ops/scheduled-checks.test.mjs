// @vitest-environment node
// AP-05 (#279): each nightly check passes on good input and fails on a deliberately broken one, so a
// real problem turns the run red and AP-06 opens one issue for it.
import { describe, expect, it } from 'vitest';
import { backupAge, freshness, migrationDrift } from './scheduled-checks.mjs';

const now = Date.UTC(2027, 1, 21, 3, 0);
const H = 3600 * 1000;
const files = ['20270221170000_f07.sql', '20270221180000_a05.sql', 'README.md'];

describe('AP-05: scheduled checks', () => {
  it('AP-05: migration drift passes when staging has exactly the repository\'s migrations', () => {
    expect(migrationDrift(['20270221170000', '20270221180000', ''], files, {}, now)).toEqual({ ok: true, problems: [] });
  });
  it('AP-05: migration drift names a migration staging is missing, and one only staging has', () => {
    const v = migrationDrift(['20270221170000', '20270101000000'], files, {}, now);
    expect(v.ok).toBe(false);
    expect(v.problems).toEqual([
      'migration 20270221180000 is on main but not applied to staging',
      'migration 20270101000000 is applied to staging but not in the repository',
    ]);
  });
  it('AP-05: migration drift allows a migration merged in the last few hours', () => {
    expect(migrationDrift(['20270221170000'], files, { '20270221180000': now - H }, now).ok).toBe(true);
    expect(migrationDrift(['20270221170000'], files, { '20270221180000': now - 4 * H }, now).ok).toBe(false);
  });
  it('AP-05: migration drift fails closed when nothing was read from staging', () => {
    expect(migrationDrift([''], files, {}, now)).toEqual({ ok: false, problems: ['no applied migrations read from staging'] });
  });

  it('AP-05: backup age passes for last night\'s backup', () => {
    expect(backupAge('staging/2027-02-21T0230Z.tar.gz.age', now)).toMatchObject({ ok: true, hours: 1 });
  });
  it('AP-05: backup age fails for an old backup, or none', () => {
    expect(backupAge('staging/2027-02-19T0230Z.tar.gz.age', now)).toMatchObject({ ok: false, problems: ['newest staging backup is 49 hours old (limit 36)'] });
    expect(backupAge('', now).ok).toBe(false);
    expect(backupAge('staging/junk', now).ok).toBe(false);
  });

  it('AP-05: freshness passes when every daily job succeeded within a day and a half', () => {
    const at = new Date(now - 20 * H).toISOString();
    expect(freshness({ 'backups.yml': at, 'retention.yml': at, 'accounts.yml': at }, now)).toEqual({ ok: true, problems: [] });
  });
  it('AP-05: freshness names a job GitHub dropped or that keeps failing', () => {
    const v = freshness({ 'backups.yml': new Date(now - 50 * H).toISOString(), 'retention.yml': null, 'accounts.yml': new Date(now - H).toISOString() }, now);
    expect(v.problems).toEqual(['backups.yml: last success 50 hours ago (limit 36)', 'retention.yml: no successful run found']);
  });
});
