import { useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { isSupabaseConfigured } from '../supabase';
import { setMonitoringUser } from '../monitoring';
import { AuthContext, type AuthState } from './context';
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

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}
