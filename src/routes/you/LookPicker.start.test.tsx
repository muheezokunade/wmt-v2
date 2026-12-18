import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// The real module with the looks on, as production is built at go-live.
beforeEach(() => { vi.stubEnv('VITE_LOOKS', 'true'); vi.resetModules(); window.localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllEnvs(); window.localStorage.clear(); });
const picked = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name: new RegExp('^' + name) });

it('a member who never chose starts in Auto, and nothing is saved for them', async () => {
  const { LookPicker } = await import('./LookPicker');
  render(<LookPicker />);
  expect(picked('Auto').checked).toBe(true);
  expect(window.localStorage.getItem('wmt.look')).toBeNull();
});

it('a member who picked Plain keeps it', async () => {
  const { LookPicker } = await import('./LookPicker');
  render(<LookPicker />);
  fireEvent.click(picked('Plain'));
  expect(picked('Plain').checked).toBe(true);
  cleanup();

  vi.resetModules(); // The app opened again.
  const { LookPicker: Again } = await import('./LookPicker');
  const { updateDocumentLook } = await import('../../lib/looks');
  render(<Again />);
  expect(picked('Plain').checked).toBe(true);
  updateDocumentLook('/today', false);
  expect(document.documentElement.dataset.look).toBe('plain');
});
