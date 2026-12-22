import { spaceSlugFromHost } from './spaceHost';

/** Which Space to open. On its own, without the Supabase client, so the first read of the day can use it (startRead.ts). */

const LAST_SPACE_KEY = 'wmt.space';

/** The app opens the Space the member used last (01 Engineering Design 5.2). */
export function lastSpaceId(): string | null {
  try {
    return window.localStorage.getItem(LAST_SPACE_KEY);
  } catch {
    return null;
  }
}

export function rememberSpace(spaceId: string): void {
  try {
    window.localStorage.setItem(LAST_SPACE_KEY, spaceId);
  } catch {
    // Private window: the app falls back to the member's first Space.
  }
}

const spaceHostsOn = import.meta.env.VITE_SPACE_HOSTS === 'true';

/** MT-08: the Space this address is for, or null on the app's own address and while Space addresses are off. */
export const addressSlug = (hostname = window.location.hostname, on = spaceHostsOn): string | null => (on ? spaceSlugFromHost(hostname) : null);
