import { supabase } from './supabase';

/**
 * Turning notifications off for a phone that signs out (SESS-01b; Muheez, 17 Dec). Kept apart from push.ts, which needs
 * sign-in, because sign-in needs this.
 */

/** How long signing out waits to tell our server. Without it, the sender drops the device when a push next bounces. */
export const TELL_MS = 3000;

async function thisDevice(): Promise<PushSubscription | null> {
  try {
    if (!('serviceWorker' in navigator)) return null;
    const registration = await navigator.serviceWorker.getRegistration();
    return (await registration?.pushManager?.getSubscription()) ?? null;
  } catch {
    return null;
  }
}

/** Ends this browser's own subscription, which no server has to allow. Does nothing when there isn't one. */
export async function dropPushHere(): Promise<void> {
  try {
    await (await thisDevice())?.unsubscribe();
  } catch {
    // Still there: AuthProvider tries again when the connection is back, or the app next opens signed out.
  }
}

/** Before this device signs out, while its sign-in still works: no more pushes to it. Never stops the sign-out. */
export async function stopPushHere(): Promise<void> {
  const device = await thisDevice();
  if (!device) return;
  if (navigator.onLine) {
    const tell = async () => { await supabase().rpc('remove_push_subscription', { p_endpoint: device.endpoint }); };
    await Promise.race([tell().catch(() => undefined), new Promise((resolve) => { setTimeout(resolve, TELL_MS); })]);
  }
  // Not waited for: with no connection a browser can take its time, and it finishes by itself.
  void dropPushHere();
}

type Device = { endpoint: string; p256dh: string; auth: string; user_agent: string | null };

/**
 * Before signing out everywhere: no more pushes to any of the member's devices. Throws if one couldn't be removed, with
 * the others put back. Returns a way to put them all back, for when the sign-out itself then fails.
 */
export async function stopPushEverywhere(): Promise<() => Promise<void>> {
  const { data, error } = await supabase().from('push_subscriptions').select('endpoint,p256dh,auth,user_agent');
  if (error) throw error;
  const devices = (data ?? []) as Device[];
  const putBack = async () => {
    await Promise.allSettled(devices.map(async (d) =>
      supabase().rpc('save_push_subscription', { p_endpoint: d.endpoint, p_p256dh: d.p256dh, p_auth: d.auth, p_user_agent: d.user_agent })));
  };
  const answers = await Promise.all(devices.map(async (d) => supabase().rpc('remove_push_subscription', { p_endpoint: d.endpoint })));
  const failed = answers.find((answer) => answer.error)?.error;
  if (failed) {
    await putBack();
    throw failed;
  }
  return putBack;
}
