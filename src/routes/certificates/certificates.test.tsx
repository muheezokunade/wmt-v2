import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as certificateImage from '../../lib/certificateImage';
import { certificatesKey, type Certificate } from '../../lib/certificates';
import { profileKey } from '../../lib/you';
import { TEST_USER, renderApp } from '../../test/renderApp';

const signedOut = { status: 'signed-out' as const, user: null };
const CERT: Certificate = {
  id: 'c1', kind: 'belt', title: 'Yellow belt', detail: 'Reached with 1,020 XP', code: 'WMT-7KQ4-X9',
  issued_at: '2027-03-10T12:00:00Z', revoked_at: null,
};

afterEach(() => vi.unstubAllGlobals());

describe('certificates (G-06)', () => {
  it('anyone, signed out, can check a code at /verify/:code', async () => {
    const view = renderApp('/verify/wmt-7kq4-x9', { auth: signedOut });
    view.queryClient.setQueryData(['verify-certificate', 'WMT-7KQ4-X9'], {
      code: 'WMT-7KQ4-X9', first_name: 'Maryam', title: 'Yellow belt', detail: 'Reached with 1,020 XP',
      space: 'We Move Tomorrow', issued_at: '2027-03-10T12:00:00Z', valid: true,
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Maryam: Yellow belt' })).toBeTruthy();
    expect(screen.getByText('Maryam earned the Yellow belt in We Move Tomorrow on 10 March 2027.')).toBeTruthy();
    expect(screen.getByText(/Certificate verified/i)).toBeTruthy();
  });

  it('says so for an unknown code, and for a withdrawn one', async () => {
    const view = renderApp('/verify/WMT-ZZZZ-ZZ', { auth: signedOut });
    view.queryClient.setQueryData(['verify-certificate', 'WMT-ZZZZ-ZZ'], null);
    expect(await screen.findByRole('heading', { level: 1, name: 'No certificate with this code' })).toBeTruthy();
    view.unmount();
    const again = renderApp('/verify/WMT-AAAA-AA', { auth: signedOut });
    again.queryClient.setQueryData(['verify-certificate', 'WMT-AAAA-AA'], {
      code: 'WMT-AAAA-AA', first_name: 'Maryam', title: 'Yellow belt', detail: null, space: 'We Move Tomorrow', issued_at: '2027-03-10T12:00:00Z', valid: false,
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'This certificate was withdrawn' })).toBeTruthy();
  });

  it('lists my certificates under You, each opening to print with its code and check address', async () => {
    const view = renderApp('/you/certificates');
    view.queryClient.setQueryData(certificatesKey(TEST_USER.id), [CERT]);
    view.queryClient.setQueryData(profileKey(TEST_USER.id), { id: TEST_USER.id, first_name: 'Maryam', gender: 'sister', time_zone: 'Africa/Lagos' });
    const link = await screen.findByRole('link', { name: /Yellow belt/ });
    expect(link.getAttribute('href')).toBe('/you/certificates/c1');
    // N-104: the row says how to open it, without the raw code.
    expect(link.textContent).toContain('10 March 2027 · View certificate');
    expect(link.textContent).not.toContain('WMT-7KQ4-X9');
    view.unmount();
    const one = renderApp('/you/certificates/c1');
    one.queryClient.setQueryData(certificatesKey(TEST_USER.id), [CERT]);
    one.queryClient.setQueryData(profileKey(TEST_USER.id), { id: TEST_USER.id, first_name: 'Maryam', gender: 'sister', time_zone: 'Africa/Lagos' });
    expect(await screen.findByRole('article', { name: 'Certificate: Yellow belt' })).toBeTruthy();
    expect(screen.getByText('Maryam')).toBeTruthy();
    expect(screen.getByText(/\/verify\/WMT-7KQ4-X9/)).toBeTruthy();
    // N-103: the code once (in the check address), and the header says when it was earned.
    expect(screen.getAllByText(/WMT-7KQ4-X9/)).toHaveLength(1);
    expect(screen.getByText('Earned 10 March 2027')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save as picture' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Print' })).toBeTruthy();
  });

  it('keeps the text version until the picture can be painted, so its frame never shows empty', async () => {
    let paint = () => {};
    const decode = vi.fn(() => new Promise<void>((done) => { paint = done; }));
    vi.stubGlobal('Image', class { src = ''; decode = decode; });
    const drawn = vi.spyOn(certificateImage, 'renderCertificate').mockResolvedValue(new Blob(['x']));
    const { createObjectURL, revokeObjectURL } = URL;
    Object.assign(URL, { createObjectURL: () => 'blob:certificate', revokeObjectURL: () => undefined });
    try {
      const view = renderApp('/you/certificates/c1');
      view.queryClient.setQueryData(certificatesKey(TEST_USER.id), [CERT]);
      view.queryClient.setQueryData(profileKey(TEST_USER.id), { id: TEST_USER.id, first_name: 'Maryam', gender: 'sister', time_zone: 'Africa/Lagos' });
      await waitFor(() => expect(decode).toHaveBeenCalled());
      expect(screen.queryByRole('img', { name: /^Certificate: Yellow belt/ })).toBeNull();
      expect(screen.getByRole('article', { name: 'Certificate: Yellow belt' })).toBeTruthy();
      paint();
      expect(await screen.findByRole('img', { name: /^Certificate: Yellow belt/ })).toBeTruthy();
      view.unmount();
    } finally {
      drawn.mockRestore();
      Object.assign(URL, { createObjectURL, revokeObjectURL });
    }
  });

  it('CERT-PDF: in the home-screen app, Save as picture and no Print (window.print does nothing there)', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(display-mode: standalone)', media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const one = renderApp('/you/certificates/c1');
    one.queryClient.setQueryData(certificatesKey(TEST_USER.id), [CERT]);
    one.queryClient.setQueryData(profileKey(TEST_USER.id), { id: TEST_USER.id, first_name: 'Maryam', gender: 'sister', time_zone: 'Africa/Lagos' });
    expect(await screen.findByRole('button', { name: 'Save as picture' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Print' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Save as PDF or print/ })).toBeNull();
  });

  it('CERT-PDF: where the phone can share a file, Share certificate comes first', async () => {
    vi.stubGlobal('navigator', Object.create(navigator, { onLine: { value: true }, share: { value: vi.fn() }, canShare: { value: () => true } }));
    const one = renderApp('/you/certificates/c1');
    one.queryClient.setQueryData(certificatesKey(TEST_USER.id), [CERT]);
    one.queryClient.setQueryData(profileKey(TEST_USER.id), { id: TEST_USER.id, first_name: 'Maryam', gender: 'sister', time_zone: 'Africa/Lagos' });
    const buttons = await screen.findAllByRole('button', { name: /Share certificate|Save as picture|Print/ });
    expect(buttons.map((b) => b.textContent)).toEqual(['Share certificate', 'Save as picture', 'Print']);
  });

  it('shows an empty list kindly', async () => {
    const view = renderApp('/you/certificates');
    view.queryClient.setQueryData(certificatesKey(TEST_USER.id), []);
    // N-86: clearly the next one, not one she has.
    const next = await screen.findByLabelText('Next certificate: Yellow belt, not earned yet');
    expect(next.textContent).toContain('NEXT CERTIFICATE');
    expect(next.textContent).toContain('1,000 XP to go, or 30 days in a row');
    expect(screen.getByRole('progressbar', { name: 'XP toward the Yellow belt' })).toBeTruthy();
  });
});
