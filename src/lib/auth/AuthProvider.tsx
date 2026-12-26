import { useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { isSupabaseConfigured } from '../supabase';
import { flushEntries } from '../journalQueue';
import { TICKS_KEY } from '../ticksKey';
import { setMonitoringUser } from '../monitoring';
import { AuthContext, type AuthState } from './context';
import { dropPushHere, keepPushHere } from '../pushOff';
import { watchUser } from './session';

/** Keeps the signed-in user in React state. Clears cached data when someone signs out. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<AuthState>(
    isSupabaseConfigured ? { status: 'loading', user: null } : { status: 'unconfigured', user: null },
  );

  useEffect(() => {
    if (!isSupabaseConfigured) return undefined;
    return watchUser((now) => {
      if (now === 'reconnecting') {
        // An open app stays open: its next refresh may work, and nothing has ended.
        setState((previous) => (previous.status === 'signed-in' ? previous : { status: 'reconnecting', user: null }));
        return;
      }
      const user = now;
      setMonitoringUser(user?.id ?? null);
      setState((previous) => {
        if (!user) {
          if (previous.status === 'signed-in') queryClient.clear();
          return { status: 'signed-out', user: null };
        }
        if (previous.status === 'signed-in' && previous.user.id === user.id && previous.user.email === user.email) {
          return previous;
        }
        return { status: 'signed-in', user };
      });
    });
  }, [queryClient]);

  // SESS-01b: a browser nobody is signed in on gets no notifications, however the sign-in ended (here, from another
  // device, or by an admin). Tried again when the connection is back, in case signing out happened without one.
  // Signed in, the other way round: our server is told again about a device whose notifications are on, in case it lost it.
  // Known gap, for after the beta: with "Stay signed in" off, a second tab is signed out on its own and ends the one
  // subscription both tabs share. The first tab would have to be asked (BroadcastChannel).
  const push = state.status === 'signed-out' ? 'drop' : state.status === 'signed-in' ? 'keep' : null;
  const userId = state.user?.id ?? null;
  useEffect(() => {
    if (!push) return undefined;
    const settle = () => void (push === 'drop' ? dropPushHere() : keepPushHere());
    settle();
    window.addEventListener('online', settle);
    return () => window.removeEventListener('online', settle);
  }, [push, userId]);

  // JOURNAL-OWNER: what this member closed a day with and couldn't send goes when the app opens and when the connection
  // is back, as Close your day says it will. Before, it waited until they closed another day.
  useEffect(() => {
    if (state.status !== 'signed-in' || !userId) return undefined;
    const sendWaiting = () => void flushEntries(userId);
    sendWaiting();
    window.addEventListener('online', sendWaiting);
    return () => window.removeEventListener('online', sendWaiting);
  }, [state.status, userId]);

  // TICK-WAITING (#830, c568): ticks still waiting go when the app opens on any page and when the connection is back, not
  // only on Today. lib/ticks loads only when something waits, so no page's first load grows. Today sends its own (and keeps
  // its screen in step as each one goes), so it's left to Today there.
  useEffect(() => {
    if (state.status !== 'signed-in' || !userId) return undefined;
    const sendTicks = () => {
      if (/^\/(dev\/)?today(\/|$)/.test(window.location.pathname)) return;
      try {
        if (!window.localStorage.getItem(TICKS_KEY)) return;
      } catch {
        return;
      }
      void import('../ticks').then(({ flushTicks }) => flushTicks(userId)).catch(() => undefined);
    };
    sendTicks();
    window.addEventListener('online', sendTicks);
    return () => window.removeEventListener('online', sendTicks);
  }, [state.status, userId]);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}
