// Unmount everything React Testing Library rendered after each test.
// (Automatic cleanup needs Vitest globals, which this project does not turn on.)
import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// The first test in a file also loads the screen's code, which can take over a second on a busy runner. A test still
// fails if what it looks for never appears; it only waits longer before saying so.
configure({ asyncUtilTimeout: 4000 });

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
