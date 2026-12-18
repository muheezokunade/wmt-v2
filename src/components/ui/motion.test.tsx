import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// UI-MOTION: the switch is a build setting; here it's faked on or off per test.
const state = vi.hoisted(() => ({ on: true }));
vi.mock('../../lib/motion', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/motion')>();
  return { ...real, useMotion: () => state.on };
});
import { Button, HoldButton, Tabs, Toggle } from '.';
import { HOLD_MS } from '../../lib/motion';

beforeEach(() => {
  state.on = true;
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('Hold to confirm (UI-MOTION)', () => {
  it('confirms only after a hold of about 600 ms; letting go early cancels it', () => {
    const confirm = vi.fn();
    render(<HoldButton onConfirm={confirm}>Sign out</HoldButton>);
    const button = screen.getByRole('button', { name: 'Sign out' });
    expect(screen.getByText('Press and hold')).toBeTruthy();
    fireEvent.pointerDown(button, { button: 0 });
    act(() => void vi.advanceTimersByTime(HOLD_MS / 2));
    fireEvent.pointerUp(button);
    act(() => void vi.advanceTimersByTime(HOLD_MS));
    expect(confirm).not.toHaveBeenCalled();
    fireEvent.pointerDown(button, { button: 0 });
    expect(button.getAttribute('data-hold')).toBe('on');
    act(() => void vi.advanceTimersByTime(HOLD_MS));
    expect(confirm).toHaveBeenCalledTimes(1);
    // The click after the pointer lets go isn't a second confirm.
    fireEvent.click(button, { detail: 1 });
    expect(confirm).toHaveBeenCalledTimes(1);
  });
  it('confirms at once from the keyboard or a screen reader (a click with no pointer)', () => {
    const confirm = vi.fn();
    render(<HoldButton onConfirm={confirm}>Delete</HoldButton>);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }), { detail: 0 });
    expect(confirm).toHaveBeenCalledTimes(1);
  });
  it('is an ordinary button with the switch off or reduce motion on', () => {
    state.on = false;
    const confirm = vi.fn();
    render(<HoldButton onConfirm={confirm}>Sign out</HoldButton>);
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }), { detail: 1 });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Press and hold')).toBeNull();
  });
  it('does nothing while disabled', () => {
    const confirm = vi.fn();
    render(<HoldButton onConfirm={confirm} disabled>Delete</HoldButton>);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Delete' }), { button: 0 });
    act(() => void vi.advanceTimersByTime(HOLD_MS * 2));
    expect(confirm).not.toHaveBeenCalled();
  });
});

describe('Progress buttons (UI-MOTION)', () => {
  it('fills while it works and shows a tick when done', () => {
    const { rerender } = render(<Button progress="busy">Saving…</Button>);
    expect(screen.getByRole('button').getAttribute('data-progress')).toBe('busy');
    rerender(<Button progress="done">Save</Button>);
    expect(screen.getByRole('button', { name: 'Done' }).getAttribute('data-progress')).toBe('done');
  });
  it('ignores progress with the switch off: the label as before', () => {
    state.on = false;
    render(<Button progress="done">Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' }).getAttribute('data-progress')).toBeNull();
  });
});

describe('Switch squash and sliding tabs (UI-MOTION)', () => {
  it('squashes the switch only after a flip', () => {
    render(<Toggle title="Reminders" checked={false} onChange={() => {}} />);
    const sw = screen.getByRole('switch', { name: 'Reminders' });
    expect(sw.getAttribute('data-moved')).toBeNull();
    fireEvent.click(sw);
    expect(sw.getAttribute('data-moved')).toBe('true');
  });
  it('draws one sliding bar under the tabs, and none with the switch off', () => {
    const tabs = [{ id: 'a', label: 'Feed' }, { id: 'b', label: 'Families' }];
    const { container, unmount } = render(<Tabs label="Sections" tabs={tabs} value="a" onChange={() => {}} />);
    expect(container.querySelector('[role="tablist"] > span[aria-hidden="true"]')).not.toBeNull();
    unmount();
    state.on = false;
    const off = render(<Tabs label="Sections" tabs={tabs} value="a" onChange={() => {}} />);
    expect(off.container.querySelector('[role="tablist"] > span[aria-hidden="true"]')).toBeNull();
  });
});
