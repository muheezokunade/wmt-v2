// Unmount everything React Testing Library rendered after each test.
// (Automatic cleanup needs Vitest globals, which this project does not turn on.)
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => cleanup());
