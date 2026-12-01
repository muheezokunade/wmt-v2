import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { authStorage, dropExpiredRememberedSession } from './auth/storage';

/**
 * The one Supabase client. Data code uses it for tables and functions (RLS protects every row).
 * Sign-in code lives only in src/lib/auth (F-11); scripts/check-auth-boundary.mjs enforces that.
 */

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
const STORAGE_KEY = 'wmt-auth';

export const isSupabaseConfigured = Boolean(url && key);

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  if (!url || !key) {
    throw new Error('Supabase is not configured: VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are missing from this build.');
  }
  if (!client) {
    dropExpiredRememberedSession(STORAGE_KEY);
    client = createClient(url, key, {
      auth: {
        storage: authStorage,
        storageKey: STORAGE_KEY,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
    });
  }
  return client;
}
