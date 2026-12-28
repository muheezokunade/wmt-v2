import { useCallback, useSyncExternalStore } from 'react';
import { useLocation, useNavigate, type To } from 'react-router-dom';

/** COACH-BUTTON: the coach opens over the page they're on. What it was opened for: a month, and whether from Plan the month. */
export type CoachAsk = { month?: string | null; plan?: boolean };

// From here there's room for a small window beside the page, which stays while they move about. Below it, it covers the page.
const ROOM = '(min-width: 700px) and (min-height: 560px)';
const media = () => (typeof window.matchMedia === 'function' ? window.matchMedia(ROOM) : null);
export const useRoom = () => useSyncExternalStore((changed) => {
  const query = media();
  query?.addEventListener('change', changed);
  return () => query?.removeEventListener('change', changed);
}, () => media()?.matches ?? false, () => false);

let asked: CoachAsk | null = null;
const listeners = new Set<() => void>();
const setAsked = (ask: CoachAsk | null) => { asked = ask; listeners.forEach((tell) => tell()); };
const listen = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };

type Kept = { coach?: CoachAsk & { pushed?: boolean } } | null;

/**
 * Open and close it. On a phone it's a step in the history, so the phone's own Back button closes it; in a window it isn't.
 * `to` opens it over another page instead (the old address, /goals/coach).
 */
export function useCoachPanel() {
  const here = useLocation();
  const navigate = useNavigate();
  const room = useRoom();
  const kept = (here.state as Kept)?.coach ?? null;
  const store = useSyncExternalStore(listen, () => asked, () => null);
  const open = useCallback((ask: CoachAsk = {}, to?: To) => {
    if (room) {
      setAsked(ask);
      if (to) navigate(to, { replace: true });
      return;
    }
    navigate(to ?? { pathname: here.pathname, search: here.search, hash: here.hash },
      { replace: Boolean(to), preventScrollReset: true, state: { ...(to ? {} : here.state as object | null), coach: { ...ask, pushed: !to } } });
  }, [here, navigate, room]);
  const close = useCallback(() => {
    setAsked(null);
    if (!kept) return;
    if (kept.pushed) return navigate(-1);
    const rest = { ...(here.state as object), coach: undefined };
    navigate({ pathname: here.pathname, search: here.search, hash: here.hash }, { replace: true, preventScrollReset: true, state: rest });
  }, [here, kept, navigate]);
  return { ask: kept ?? store, open, close };
}
