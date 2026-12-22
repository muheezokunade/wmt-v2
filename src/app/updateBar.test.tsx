import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { onNewVersion } from './appUpdate';
import { UpdateBar } from './UpdateBar';

describe('UpdateBar (D-16)', () => {
  it('appears when a new version waits, with a Refresh button', () => {
    render(<UpdateBar />);
    expect(screen.queryByText('New version ready')).toBeNull();
    act(() => onNewVersion());
    expect(screen.getByRole('status').textContent).toContain('New version ready');
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy();
  });

  it('"Later" puts it away until the next version', () => {
    render(<UpdateBar />);
    act(() => onNewVersion());
    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(screen.queryByText('New version ready')).toBeNull();
    act(() => onNewVersion());
    expect(screen.getByText('New version ready')).toBeTruthy();
  });

  it('waits for the connection, since Refresh needs one (M-01)', () => {
    render(<UpdateBar />);
    act(() => onNewVersion());
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    act(() => { window.dispatchEvent(new Event('offline')); });
    expect(screen.queryByText('New version ready')).toBeNull();
    onLine.mockReturnValue(true);
    act(() => { window.dispatchEvent(new Event('online')); });
    expect(screen.getByText('New version ready')).toBeTruthy();
    onLine.mockRestore();
  });
});
