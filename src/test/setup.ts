// Unmount everything React Testing Library rendered after each test.
// (Automatic cleanup needs Vitest globals, which this project does not turn on.)
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

afterEach(() => cleanup());

// F-10: admin pages ask owners and admins for a second sign-in step. Other tests start as if it was
// already passed (aal2); src/app/adminMfaGate.test.tsx sets each case itself.
vi.mock('../lib/auth/mfa', async (importOriginal) => {
  const real = await importOriginal<typeof import('../lib/auth/mfa')>();
  return {
    ...real,
    assuranceLevel: vi.fn().mockResolvedValue('aal2'),
    verifiedTotpFactor: vi.fn().mockResolvedValue('factor'),
    startTotpSetup: vi.fn(),
    verifyTotp: vi.fn().mockResolvedValue(undefined),
  };
});
