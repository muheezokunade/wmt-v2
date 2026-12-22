import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import * as standIn from './supabaseUnused';

describe('supabase-js without the parts this app does not use (TODAY-FAST)', () => {
  it('still starts, and says so plainly if one of them is used', () => {
    const db = createClient('http://api.test', 'anon', {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    expect(typeof db.from).toBe('function');
    expect(typeof db.rpc).toBe('function');
    expect(() => new standIn.RealtimeClient().channel()).toThrow(/left out/);
    expect(() => new standIn.StorageClient().from()).toThrow(/left out/);
    expect(() => new standIn.FunctionsClient().invoke()).toThrow(/left out/);
  });
});
