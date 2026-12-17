import { accessToken, freshAccessToken } from './auth';
import { supabase } from './supabase';

/**
 * Web push on this device (D-08, 01 Engineering Design 10). On iPhone it works only once WMT is
 * on the Home Screen (iOS 16.4 or later), which the install card explains.
 */
const vapidKey = import.meta.env.VITE_VAPID_PUBLIC_KEY;

export type PushState = 'unsupported' | 'needs-install' | 'not-configured' | 'blocked' | 'off' | 'on';

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

function keyBytes(base64url: string): Uint8Array {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const bin = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export async function pushState(): Promise<PushState> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return isIos() && !isStandalone() ? 'needs-install' : 'unsupported';
  }
  if (!vapidKey) return 'not-configured';
  if (Notification.permission === 'denied') return 'blocked';
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  return subscription ? 'on' : 'off';
}

export async function turnOnPush(): Promise<PushState> {
  if (!vapidKey) return 'not-configured';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
  const registration = await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidKey) }));
  const json = subscription.toJSON() as { endpoint: string; keys?: { p256dh?: string; auth?: string } };
  const { error } = await supabase().rpc('save_push_subscription', {
    p_endpoint: json.endpoint,
    p_p256dh: json.keys?.p256dh ?? '',
    p_auth: json.keys?.auth ?? '',
    p_user_agent: navigator.userAgent.slice(0, 300),
  });
  if (error) throw new Error(error.message);
  return 'on';
}

export async function turnOffPush(): Promise<PushState> {
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (subscription) {
    await supabase().rpc('remove_push_subscription', { p_endpoint: subscription.endpoint });
    await subscription.unsubscribe();
  }
  return 'off';
}

// D-08: "Send a test" — the notify Worker pushes the lock reminder to this member's devices now.
const notifyUrl = import.meta.env.VITE_NOTIFY_URL as string | undefined;

/** Whether this build can send a test (the notify Worker's address is set). */
export function testPushAvailable(): boolean {
  return Boolean(notifyUrl);
}

export type TestPushResult =
  | { sent: number; devices: number }
  | { error: 'no_device' | 'push_off' | 'slow_down' | 'sending_off' | 'not_signed_in' | 'failed' };

export async function sendTestPush(spaceId: string, fetcher: typeof fetch = fetch): Promise<TestPushResult> {
  if (!notifyUrl) return { error: 'sending_off' };
  const token = await accessToken();
  if (!token) return { error: 'not_signed_in' };
  const call = (bearer: string) =>
    fetcher(`${notifyUrl}/v1/test?space=${encodeURIComponent(spaceId)}`, { method: 'POST', headers: { Authorization: `Bearer ${bearer}` } });
  try {
    let response = await call(token);
    // A stored sign-in can be refused after the phone slept; refresh it once and retry (as checkout does).
    if (response.status === 401) {
      const fresh = await freshAccessToken();
      if (fresh && fresh !== token) response = await call(fresh);
    }
    const body = (await response.json().catch(() => ({}))) as { sent?: number; devices?: number; error?: string };
    if (response.ok && typeof body.sent === 'number') return { sent: body.sent, devices: body.devices ?? body.sent };
    if (response.status === 401) return { error: 'not_signed_in' };
    const known = ['no_device', 'push_off', 'slow_down', 'sending_off'] as const;
    return { error: (known as readonly string[]).includes(body.error ?? '') ? (body.error as (typeof known)[number]) : 'failed' };
  } catch {
    return { error: 'failed' };
  }
}
