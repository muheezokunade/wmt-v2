/**
 * PRAYER-STILL (Reviewer, #830 27 Dec 15:21): for a member who uses their location, which saved place they last used on
 * this phone, so Today can put its list in order while the location is still loading. Kept per member and only as the key
 * the prayer times are kept under (2 decimals, never finer). Forgotten when they stop using their location or sign out, so
 * a shared phone never uses the last person's place.
 */
const KEY = 'wmt.prayer-place.v1';
type Kept = Record<string, string>;

function read(): Kept {
  try {
    const kept = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as unknown;
    return kept && typeof kept === 'object' ? (kept as Kept) : {};
  } catch {
    return {};
  }
}
function write(kept: Kept): void {
  try {
    if (Object.keys(kept).length) window.localStorage.setItem(KEY, JSON.stringify(kept));
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: Today waits for the location instead.
  }
}

/** The place this member last used on this phone, or null. */
export function rememberedPlace(userId: string | null): string | null {
  return userId ? (read()[userId] ?? null) : null;
}

/** Keep this member's place (a position's key), or forget it with null. */
export function rememberPlace(userId: string, place: string | null): void {
  const kept = read();
  if ((kept[userId] ?? null) === place) return;
  if (place && place.startsWith('@')) kept[userId] = place;
  else delete kept[userId];
  write(kept);
}

/** Signing out: this member's place goes. */
export function forgetPlace(userId: string): void {
  rememberPlace(userId, null);
}
