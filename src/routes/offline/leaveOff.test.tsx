import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useLeavePhone } from './useLeavePhone';

// VITE_OFFLINE off: signing out is as it was before the offline work.
function Out({ end, done, failed }: { end: () => Promise<void>; done: () => void; failed?: (e: unknown) => void }) {
  const { leave, busy, sheet } = useLeavePhone(end);
  return <><button disabled={busy} onClick={() => void leave(done, failed)}>Sign out</button>{sheet}</>;
}

it('with the switch off it ends the sign-in, then goes on, and asks nothing', async () => {
  const steps: string[] = [];
  render(<Out end={async () => { steps.push('end'); }} done={() => { steps.push('done'); }} />);
  await act(async () => { fireEvent.click(screen.getByText('Sign out')); });
  expect(steps).toEqual(['end', 'done']);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('with the switch off, a sign-out that fails is told, and the button works again', async () => {
  const done = vi.fn(); const failed = vi.fn(); const why = new Error('no');
  render(<Out end={() => Promise.reject(why)} done={done} failed={failed} />);
  await act(async () => { fireEvent.click(screen.getByText('Sign out')); });
  expect(failed).toHaveBeenCalledWith(why);
  expect(done).not.toHaveBeenCalled();
  expect((screen.getByText('Sign out') as HTMLButtonElement).disabled).toBe(false);
});
