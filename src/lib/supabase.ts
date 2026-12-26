import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { memberFetch } from './auth/fetch';
import { noteSignIn } from './offline/open/pass';
import { AUTH_STORAGE_KEY, authStorage, hasSavedSession, honourOldChoice } from './auth/storage';

/**
 * The one Supabase client. Data code uses it for tables and functions (RLS protects every row).
 * Sign-in code lives only in src/lib/auth (F-11); scripts/check-auth-boundary.mjs enforces that.
 */

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
const STORAGE_KEY = AUTH_STORAGE_KEY;

export const isSupabaseConfigured = Boolean(url && key);

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  if (!url || !key) {
    throw new Error('Supabase is not configured: VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are missing from this build.');
  }
  if (!client) {
    honourOldChoice(STORAGE_KEY);
    client = createClient(url, key, {
      auth: {
        storage: authStorage,
        storageKey: STORAGE_KEY,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
      global: { fetch: memberFetch(STORAGE_KEY, key, import.meta.env.VITE_OFFLINE === 'true' ? noteSignIn((...args) => fetch(...args)) : undefined) },
    });
  }
  return client;
}

/** SESS-01: a sign-in is saved on this device, whether or not it could be refreshed just now. */
export const isSignInSaved = () => hasSavedSession(STORAGE_KEY);
