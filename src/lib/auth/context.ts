import { createContext, useContext } from 'react';
import type { AuthUser } from './session';

export type AuthState =
  | { status: 'loading'; user: null }
  | { status: 'signed-out'; user: null }
  | { status: 'signed-in'; user: AuthUser }
  /** This build has no Supabase settings (local dev without .env, or CI). */
  | { status: 'unconfigured'; user: null };

export const AuthContext = createContext<AuthState>({ status: 'loading', user: null });

export function useAuth(): AuthState {
  return useContext(AuthContext);
}
