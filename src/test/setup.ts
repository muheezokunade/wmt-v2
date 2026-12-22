// Unmount everything React Testing Library rendered after each test.
// (Automatic cleanup needs Vitest globals, which this project does not turn on.)
import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

afterEach(() => cleanup());

// The first screen a file opens also loads its code. On a busy runner that took just over the default 1 second and
// failed #778 (22 Dec) with nothing wrong. A screen that never shows still fails, inside the test's own 5 seconds.
configure({ asyncUtilTimeout: 4000 });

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
