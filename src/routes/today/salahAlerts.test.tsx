import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { SalahAlertsCard } from './SalahAlertsCard';
import { firstDayLine, pushNow } from '../../lib/salahAlertsCard';

// SALAH-ALERTS: the card as Muheez saw it (Reviewer, 26 Dec 15:06), and the first-day line.
const card = (props: Partial<Parameters<typeof SalahAlertsCard>[0]>) => {
  const calls = { location: vi.fn(), notifications: vi.fn(), off: vi.fn() };
  render(
    <MemoryRouter>
      <SalahAlertsCard place={null} push="off" onLocation={calls.location} onNotifications={calls.notifications} onOff={calls.off} {...props} />
    </MemoryRouter>,
  );
  return calls;
};

describe('salah alerts on Today', () => {
  it('with a place and notifications on, the member is simply told they are on, with how to turn them off', () => {
    const calls = card({ place: 'Lagos', push: 'on' });
    expect(screen.getByRole('status').textContent).toContain('Salah alerts are on: one at each prayer time, for Lagos.');
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
    expect(calls.off).toHaveBeenCalledTimes(1);
  });

  it('with no place, it asks, and says the phone will ask about notifications next', () => {
    const calls = card({ place: null, push: 'off' });
    expect(screen.getByRole('heading').textContent).toBe('Get an alert at each salah?');
    expect(screen.getByText(/Then your phone asks if WMT may send notifications/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Type a city' }).getAttribute('href')).toBe('/you/settings');
    fireEvent.click(screen.getByRole('button', { name: 'Use my location' }));
    expect(calls.location).toHaveBeenCalledTimes(1);
  });

  it('with a place but notifications off, it never says they are on', () => {
    const calls = card({ place: 'Lagos', push: 'off' });
    expect(screen.queryByText(/Salah alerts are on/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Turn on notifications' }));
    expect(calls.notifications).toHaveBeenCalledTimes(1);
  });

  it('with notifications refused before, it says where to allow them, as the phone can\'t ask again', () => {
    card({ place: 'Lagos', push: 'blocked' });
    expect(screen.getByText(/Notifications are blocked for WMT on this phone/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Turn on notifications' })).toBeNull();
  });

  it('"No thanks" turns them off, and a problem is said', () => {
    const calls = card({ place: null, push: 'off', note: "We couldn't save your location. Please try again." });
    expect(screen.getByRole('alert').textContent).toContain("couldn't save your location");
    fireEvent.click(screen.getByRole('button', { name: 'No thanks' }));
    expect(calls.off).toHaveBeenCalledTimes(1);
  });

  it('busy, the buttons wait', () => {
    card({ place: null, push: 'off', busy: true });
    expect((screen.getByRole('button', { name: 'Use my location' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows "Salah alerts are on" on the first day only', () => {
    const kept = new Map<string, string>();
    const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
    expect(firstDayLine('2027-03-11', storage)).toBe(true);
    expect(firstDayLine('2027-03-11', storage)).toBe(true);
    expect(firstDayLine('2027-03-12', storage)).toBe(false);
  });

  it('treats a phone that can\'t take notifications as neither on nor off', () => {
    expect(['on', 'off', 'blocked', 'needs-install', 'unsupported', 'not-configured', null].map(pushNow))
      .toEqual(['on', 'off', 'blocked', 'other', 'other', 'other', 'other']);
  });
});
