import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LookPicker } from './LookPicker';

vi.mock('../../lib/looks', async (original) => {
  const module = await original<typeof import('../../lib/looks')>();
  return { ...module, get looksEnabled() { return import.meta.env.VITE_LOOKS === 'true'; } };
});

describe('Settings → Look', () => {
  it('hides the row with the build flag off', () => {
    vi.stubEnv('VITE_LOOKS', '');
    try {
      render(<LookPicker />);
      expect(screen.queryByRole('heading', { name: 'Look' })).toBeNull();
    } finally { vi.unstubAllEnvs(); }
  });

  it('offers four labelled choices with the build flag on', () => {
    vi.stubEnv('VITE_LOOKS', 'true');
    try {
      render(<LookPicker />);
      expect(screen.getAllByRole('radio')).toHaveLength(4);
      for (const name of ['Plain', 'Dawn', 'Dusk', 'Auto']) {
        expect(screen.getByRole('radio', { name: new RegExp('^' + name) })).toBeTruthy();
      }
    } finally { vi.unstubAllEnvs(); }
  });
});
