import { useCallback, useSyncExternalStore } from 'react';
import { useLocation, useNavigate, type To } from 'react-router-dom';
import { useAuth } from './auth';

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

/** Whose it is: on a shared computer or phone, the next person never finds it open. */
type Asked = CoachAsk & { who: string | null };
let asked: Asked | null = null;
const listeners = new Set<() => void>();
const setAsked = (ask: Asked | null) => { asked = ask; listeners.forEach((tell) => tell()); };
const listen = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };

/** They signed out, or another account took over: what's open now is put away, and nothing opened after it. */
export const putAwayCoach = () => { const now = asked; return () => { if (now && asked === now) setAsked(null); }; };

type Kept = { coach?: Asked & { pushed?: boolean } } | null;

/**
 * Open and close it. On a phone it's a step in the history, so the phone's own Back button closes it; in a window it isn't.
 * `to` opens it over another page instead (the old address, /goals/coach).
 */
export function useCoachPanel() {
  const who = useAuth().user?.id ?? null;
  const here = useLocation();
  const navigate = useNavigate();
  const room = useRoom();
  const mine = <T extends Asked>(ask: T | null | undefined): T | null => (ask && who && ask.who === who ? ask : null);
  const kept = mine((here.state as Kept)?.coach);
  const store = mine(useSyncExternalStore(listen, () => asked, () => null));
  const open = useCallback((ask: CoachAsk = {}, to?: To) => {
    if (room) {
      setAsked({ ...ask, who });
      if (to) navigate(to, { replace: true });
      return;
    }
    navigate(to ?? { pathname: here.pathname, search: here.search, hash: here.hash },
      { replace: Boolean(to), preventScrollReset: true, state: { ...(to ? {} : here.state as object | null), coach: { ...ask, who, pushed: !to } } });
  }, [here, navigate, room, who]);
  const close = useCallback(() => {
    setAsked(null);
    if (!kept) return;
    if (kept.pushed) return navigate(-1);
    const rest = { ...(here.state as object), coach: undefined };
    navigate({ pathname: here.pathname, search: here.search, hash: here.hash }, { replace: true, preventScrollReset: true, state: rest });
  }, [here, kept, navigate]);
  return { ask: kept ?? store, open, close };
}
