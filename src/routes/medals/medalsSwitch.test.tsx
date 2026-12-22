// MEDALS-SWITCH and M-48 (Reviewer, 22 Dec): medals have two switches. VITE_MEDALS shows the medal case; the server's
// `medals` flag sends "a new medal" notifications, which open /you/medals/<certificate>. No mix of the two may land
// on an empty "Medals aren't here yet." screen.
import { readdirSync, readFileSync } from 'node:fs';
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { certificatesKey, type Certificate } from '../../lib/certificates';
import { profileKey } from '../../lib/you';
import { TEST_USER, renderApp } from '../../test/renderApp';

const vite = vi.hoisted(() => ({ on: false }));
vi.mock('../../lib/medals', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/medals')>();
  return { ...real, get medalsEnabled() { return vite.on; } };
});

const CERT: Certificate = { id: 'c1', kind: 'belt', title: 'Yellow belt', detail: null, code: 'WMT-AAAA-AA', issued_at: '2027-03-10T12:00:00Z', revoked_at: null };

/** Where the newest migration's medal notification points, for certificate c1. */
function notificationLink(): string {
  const dir = 'supabase/migrations';
  const file = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().reverse()
    .find((f) => readFileSync(`${dir}/${f}`, 'utf8').includes("feature_enabled('medals'"));
  const sql = readFileSync(`${dir}/${file}`, 'utf8');
  const m = /v_url := '([^']+)' \|\| new\.id;/.exec(sql);
  expect(m, 'the medal notification link').not.toBeNull();
  return `${m![1]}c1`;
}

async function open(path: string) {
  const view = renderApp(path);
  view.queryClient.setQueryData(certificatesKey(TEST_USER.id), [CERT]);
  view.queryClient.setQueryData(profileKey(TEST_USER.id), { id: TEST_USER.id, first_name: 'Maryam', gender: 'sister', time_zone: 'Africa/Lagos' });
  return view;
}

describe('MEDALS-SWITCH: every mix of the two switches leads somewhere with something in it', () => {
  const cases = [
    { flag: true, on: true, path: () => notificationLink(), sees: 'medal' },
    { flag: true, on: false, path: () => notificationLink(), sees: 'certificate' },
    { flag: false, on: true, path: () => '/you/medals', sees: 'case' },
    { flag: false, on: false, path: () => '/you/medals', sees: 'list' },
  ] as const;
  it.each(cases)('notifications $flag, case $on → $sees', async ({ on, path, sees }) => {
    vite.on = on;
    await open(path());
    expect(screen.queryByText(/aren’t here yet/)).toBeNull();
    if (sees === 'medal') expect(await screen.findByRole('link', { name: 'See its certificate' })).toBeTruthy();
    if (sees === 'certificate') expect(await screen.findByRole('article', { name: 'Certificate: Yellow belt' })).toBeTruthy();
    if (sees === 'case') expect(await screen.findByRole('heading', { name: 'Still to earn' })).toBeTruthy();
    if (sees === 'list') {
      expect(await screen.findByRole('heading', { level: 1, name: 'Medals and certificates' })).toBeTruthy();
      expect(screen.getByRole('link', { name: /Yellow belt/ })).toBeTruthy();
    }
  });

  it('with the case off, an old medal address with no certificate still lands on the list', async () => {
    vite.on = false;
    await open('/you/medals/not-a-medal');
    expect(await screen.findByText('This certificate isn’t in your list.')).toBeTruthy();
  });
});
