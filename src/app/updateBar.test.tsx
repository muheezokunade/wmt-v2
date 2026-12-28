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

describe('BAR-OFF-WELCOME (#830 28 Dec)', () => {
  const at = (path: string) => window.history.replaceState(null, '', path);
  it('not on the welcome steps, sign-in or Join, where it covered the step\'s button; it shows again on the next screen', () => {
    const listeners = new Set<() => void>();
    const subscribePath = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };
    at('/welcome/6');
    render(<UpdateBar subscribePath={subscribePath} />);
    act(() => onNewVersion());
    expect(screen.queryByText('New version ready')).toBeNull();
    for (const path of ['/welcome/manifesto', '/signin', '/signin/code', '/join/2027']) {
      act(() => { at(path); listeners.forEach((l) => l()); });
      expect(screen.queryByText('New version ready'), path).toBeNull();
    }
    act(() => { at('/today'); listeners.forEach((l) => l()); });
    expect(screen.getByText('New version ready')).toBeTruthy();
    at('/');
  });
  it('only those: /joined or /welcomes are other pages', async () => {
    const { BAR_HIDDEN_ON } = await import('./UpdateBar');
    expect(['/welcome/1', '/welcome', '/signin', '/join/2027'].every((p) => BAR_HIDDEN_ON.test(p))).toBe(true);
    expect(['/today', '/joined', '/welcomes', '/you/signin-help'].some((p) => BAR_HIDDEN_ON.test(p))).toBe(false);
  });
});
