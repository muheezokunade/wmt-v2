// EXCUSED-ANYTIME (Reviewer, #830 25 Dec): on a sister's own saved action in a locked month, "Skip on excused days" saves
// at once, from today, and says so. Brothers never see it.
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Action } from '../../lib/goals';
import { ActionCard } from './ActionCard';

const ACTION: Action = { id: 't1', title: 'Read from the Mushaf', schedule: 'daily', days: null, anchor: 'after_fajr', at_time: null, must: false, excused: false };

describe('EXCUSED-ANYTIME', () => {
  it('saves at once, from today, and says so', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const change = vi.fn();
    render(<ActionCard action={ACTION} locked sister onChange={change} onDone={() => undefined} onSaveExcused={save} />);
    expect(screen.getByText('From today. Days before stay as they are.')).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: /^Skip on excused days/ }));
    expect(save).toHaveBeenCalledWith(true);
    expect(change).toHaveBeenCalledWith({ excused: true });
    expect(await screen.findByText('Saved. From today, your excused days set it aside.')).toBeTruthy();
    // Its (i) is beside the title.
    expect(screen.getByRole('button', { name: /About Skip on excused days/ })).toBeTruthy();
  });

  it('once today has closed, it says from tomorrow', async () => {
    render(<ActionCard action={ACTION} locked sister onChange={() => undefined} onDone={() => undefined}
      onSaveExcused={vi.fn().mockResolvedValue('tomorrow')} />);
    fireEvent.click(screen.getByRole('switch', { name: /^Skip on excused days/ }));
    expect(await screen.findByText('Saved. From tomorrow, your excused days set it aside.')).toBeTruthy();
    expect(screen.getByText('From tomorrow: today has closed.')).toBeTruthy();
  });

  it('says when it didn\'t save', async () => {
    render(<ActionCard action={{ ...ACTION, excused: true }} locked sister onChange={() => undefined} onDone={() => undefined}
      onSaveExcused={vi.fn().mockRejectedValue(new Error('network'))} />);
    fireEvent.click(screen.getByRole('switch', { name: /^Skip on excused days/ }));
    expect(await screen.findByText("That didn't save. Try again.")).toBeTruthy();
  });

  it('on its last day after the lock, it says the action ends today', async () => {
    render(<ActionCard action={ACTION} locked sister onChange={() => undefined} onDone={() => undefined}
      onSaveExcused={vi.fn().mockRejectedValue(new Error('This action ends today, and today has closed, so there is no day left to change.'))} />);
    fireEvent.click(screen.getByRole('switch', { name: /^Skip on excused days/ }));
    expect(await screen.findByText('This action ends today, and today has closed, so there is no day left to change.')).toBeTruthy();
  });

  it('a brother never sees it', () => {
    render(<ActionCard action={ACTION} locked onChange={() => undefined} onDone={() => undefined} onSaveExcused={vi.fn()} />);
    expect(screen.queryByRole('switch', { name: /^Skip on excused days/ })).toBeNull();
  });
});
