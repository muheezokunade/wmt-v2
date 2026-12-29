// PLACE-NOT-FOUND (Reviewer, #830 29 Dec 16:12): when the prayer-times service doesn't know their city, Today shows no
// Salah alerts card, and Notifications says no alert can come. Offline or a service that's down changes nothing.
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SalahAlertsToday from './SalahAlertsToday';
import { salahFlagKey } from '../../lib/salahAlerts';
import { profileKey } from '../../lib/you';
import { prayerLocationKey } from '../../lib/prayerLocation';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); window.localStorage.clear(); });

function today(lost: boolean) {
  window.history.replaceState(null, '', '/dev/today?salah=on');
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <SalahAlertsToday spaceId="s" builtin userId="u" place="Lagoss" method={3} day="2027-03-10" lost={lost} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('PLACE-NOT-FOUND: Today', () => {
  it('a city that can be found: "Salah alerts are on", as before', async () => {
    today(false);
    expect(await screen.findByText(/Salah alerts are on/)).toBeTruthy();
  });
  it('a city that can\'t be found: no card at all', async () => {
    today(true);
    await new Promise((done) => setTimeout(done, 50));
    expect(screen.queryByText(/Salah alerts/)).toBeNull();
    expect(screen.queryByText(/Get an alert at each Salah/)).toBeNull();
  });
});

describe('PLACE-NOT-FOUND: Notifications', () => {
  async function settings(answer: () => Promise<Response>) {
    vi.stubGlobal('fetch', (url: string) => (String(url).includes('aladhan') ? answer() : Promise.reject(new Error('not in this test'))));
    vi.stubGlobal('Notification', Object.assign(function Notification() {}, { permission: 'granted', requestPermission: async () => 'granted' }));
    const view = renderApp('/you/settings');
    view.queryClient.setQueryData(salahFlagKey(TEST_SPACE.id), true);
    view.queryClient.setQueryData(profileKey(TEST_USER.id), {
      id: TEST_USER.id, first_name: 'Amina', gender: 'sister', time_zone: 'Africa/Lagos', family_visibility_at: null,
      deletion_requested_at: null, created_at: '', prayer_city: 'Lagoss', prayer_country: 'Nigeria', prayer_method: 3,
    });
    return view;
  }
  it('a city the service doesn\'t know: "We can\'t find prayer times for Lagoss, so no alerts can come…"', async () => {
    await settings(() => Promise.resolve(Response.json({ code: 400, data: 'Unable to find the city.' }, { status: 400 })));
    expect(await screen.findByText("We can't find prayer times for Lagoss, so no alerts can come. Check your city above, or use your location.", {}, { timeout: 4000 })).toBeTruthy();
  });
  it('a place from "Use my location" (no city): the usual line, as there is no city to correct', async () => {
    const view = await settings(() => Promise.resolve(Response.json({ code: 400, data: 'Unable to find the place.' }, { status: 400 })));
    view.queryClient.setQueryData(prayerLocationKey(TEST_USER.id), { lat: 6.45, lng: 3.39, label: 'Near you', tz: null });
    expect(await screen.findByText(/An alert at each prayer time, for/, {}, { timeout: 4000 })).toBeTruthy();
    await new Promise((done) => setTimeout(done, 1500));
    expect(screen.queryByText(/We can't find prayer times/)).toBeNull();
  });
  it('offline: the usual line, because the alerts may still come', async () => {
    await settings(() => Promise.reject(new TypeError('Failed to fetch')));
    expect(await screen.findByText(/An alert at each prayer time, for Lagoss\./, {}, { timeout: 4000 })).toBeTruthy();
    await new Promise((done) => setTimeout(done, 1500));
    await waitFor(() => expect(screen.queryByText(/We can't find prayer times/)).toBeNull());
  });
});
