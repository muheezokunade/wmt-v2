/** What a screen needs to know of a read (a TanStack query fits). */
export type Read = { data?: unknown; isError?: boolean; fetchStatus?: string; refetch: () => unknown };

/**
 * UX-TRUTH: a read that failed, or can't start for lack of a connection, with nothing saved from before. A screen shows
 * <LoadError> for it, never "0" or "Nothing here": we don't know that.
 */
export const notLoaded = (read: Read): boolean => read.data === undefined && (Boolean(read.isError) || read.fetchStatus === 'paused');
