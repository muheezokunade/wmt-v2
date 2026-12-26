import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { OfflineContext } from '../../lib/offline/open/context';
import type { MemberStore } from '../../lib/offline/types';
import { useLeavePhone } from './useLeavePhone';

// OFFLINE-5: no connection, and the part of the app that signs out with care was never fetched (stay-signed-in.suite.ts).
vi.hoisted(() => vi.stubEnv('VITE_OFFLINE', 'true'));
vi.mock('../../lib/offline/open/leaving', () => { throw new TypeError('Failed to fetch dynamically imported module'); });

it('signing out still works, and removes nothing it couldn’t warn about', async () => {
  const removeAll = vi.fn();
  const store = new Proxy({ memberId: 'u1' }, { get: (own, key) => (key in own ? own[key as 'memberId'] : removeAll) }) as unknown as MemberStore;
  const end = vi.fn(async () => {}); const done = vi.fn();
  function Out() { const { leave, sheet } = useLeavePhone(end); return <><button onClick={() => void leave(done)}>Sign out</button>{sheet}</>; }
  render(<OfflineContext.Provider value={{ store, sender: null, openedHere: false }}><Out /></OfflineContext.Provider>);
  await act(async () => { fireEvent.click(screen.getByText('Sign out')); });
  await waitFor(() => expect(done).toHaveBeenCalledTimes(1));
  expect(end).toHaveBeenCalledTimes(1);
  expect(removeAll).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
});
