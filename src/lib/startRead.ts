import { savedAccess } from './auth/storage';
import { addressSlug, lastSpaceId } from './lastSpace';

/**
 * TODAY-FAST (#27, 22 Dec): opening the app on Today asks for everything a tick needs in one read (public.today_start),
 * sent by the first script (main.tsx) while the rest of the code is still loading. todayStart.ts puts the answer where
 * the screens look for it. Kept free of the Supabase client and React Query, which arrive much later.
 * It only saves time: with no sign-in ready to use, or if it fails or is slow, every screen asks for its own, as before.
 */
export type StartAnswer = { userId: string; start: unknown; at: number };

/** After this the screens stop waiting for it. */
export const START_WAIT_MS = 6000;

let pending: Promise<StartAnswer | null> | null = null;

export function askTodayStart(path = window.location.pathname): void {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (pending || path !== '/today' || !url || !key) return;
  // A sign-in that has to be refreshed first is the Supabase client's job; then there's no early read.
  const access = savedAccess();
  if (!access) return;
  const stop = new AbortController();
  const timer = window.setTimeout(() => stop.abort(), START_WAIT_MS);
  pending = fetch(`${url}/rest/v1/rpc/today_start`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${access.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_space: lastSpaceId(), p_slug: addressSlug() }),
    signal: stop.signal,
  }).then(async (response) => (response.ok ? { userId: access.userId, start: (await response.json()) as unknown, at: Date.now() } : null))
    .catch(() => null)
    .finally(() => window.clearTimeout(timer));
}

/** The answer on its way, if any. It is used once: after that everything is read as usual. */
export const startPending = (): Promise<StartAnswer | null> | null => pending;
export function startUsed(): void { pending = null; }
