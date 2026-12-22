/**
 * TODAY-FAST (#27, 22 Dec): supabase-js always brings its realtime, storage and functions clients, about 22 KB compressed
 * that every member downloaded before Today could open, and this app uses none of them (it polls, keeps files in R2
 * through the files Worker, and has no Edge Functions). vite.config.ts puts these in their place.
 * To use one of them, take its line out of `unusedSupabase` there: until then, calling it says so.
 */
const off = (part: string): never => {
  throw new Error(`Supabase ${part} is left out of this app's build: see src/lib/supabaseUnused.ts`);
};

/** The client passes every new sign-in token to realtime; there is no connection to tell. */
export class RealtimeClient {
  setAuth(): Promise<void> { return Promise.resolve(); }
  channel(): never { return off('realtime'); }
  getChannels(): never[] { return []; }
  removeChannel(): never { return off('realtime'); }
  removeAllChannels(): Promise<never[]> { return Promise.resolve([]); }
}

export class StorageClient {
  from(): never { return off('storage'); }
}
export class StorageApiError extends Error {}

export class FunctionsClient {
  setAuth(): void { /* nothing to tell */ }
  invoke(): never { return off('functions'); }
}
export class FunctionsError extends Error {}
export class FunctionsFetchError extends FunctionsError {}
export class FunctionsHttpError extends FunctionsError {}
export class FunctionsRelayError extends FunctionsError {}
export const FunctionRegion = {} as const;
