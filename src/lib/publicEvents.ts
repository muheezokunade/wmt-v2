import { useEffect, useState } from 'react';

/**
 * EVENTS (#27, Reviewer 20 Dec): the home page and About show the next open events. The home page loads without the
 * app (main.tsx: no router, no query cache, no Supabase client on a first visit), so this asks the database's public
 * functions with one small request instead. Nothing here sees the Meet or WhatsApp links.
 */
export type UpcomingEvent = { key: string; title: string; subline: string; starts_at: string; ends_at: string };

export async function fetchUpcomingEvents(limit = 3, send: typeof fetch = fetch): Promise<UpcomingEvent[]> {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !key) return [];
  const response = await send(`${url}/rest/v1/rpc/public_events`, {
    method: 'POST',
    headers: { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}), 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_limit: limit }),
  });
  if (!response.ok) return [];
  const data: unknown = await response.json();
  return Array.isArray(data)
    ? data.filter((x): x is UpcomingEvent => Boolean(x) && typeof x.key === 'string' && typeof x.title === 'string')
    : [];
}

/** What useUpcoming gives until the answer is in: empty, like "none", but a page can tell them apart and keep the space. */
export const NOT_YET: UpcomingEvent[] = [];

/** Upcoming events, soonest first; empty while loading, offline, or when none is open. */
export function useUpcoming(limit = 3) {
  const [events, setEvents] = useState<UpcomingEvent[]>(NOT_YET);
  useEffect(() => {
    let live = true;
    fetchUpcomingEvents(limit).then((list) => { if (live) setEvents(list); }).catch(() => { if (live) setEvents([]); });
    return () => { live = false; };
  }, [limit]);
  return events;
}
