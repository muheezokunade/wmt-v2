import { readFriendCode } from './friendCode';

/**
 * OPEN-OUTSIDE (Muheez, 29 Dec): Google refuses to sign anyone in inside another app's own browser (Instagram, Facebook,
 * TikTok…), with an error page of its own. There, the Google button gives way to how to open WMT in Chrome or Safari.
 */
export interface InAppBrowser {
  /** The app whose browser this is, when it says so. */
  app: string | null;
  phone: 'android' | 'iphone';
  /** Meta's apps on iPhone don't let a page open Safari: only their own menu does. */
  canOpen: boolean;
}

const APPS: [RegExp, string][] = [
  [/Instagram/i, 'Instagram'],
  [/Barcelona/, 'Threads'],
  [/MessengerForiOS|Orca-Android|FB_IAB\/(?:Orca|MESSENGER)/i, 'Messenger'],
  [/FBAN|FBAV|FB_IAB/, 'Facebook'],
  [/WhatsApp\//i, 'WhatsApp'],
  [/musical_ly|BytedanceWebview|TikTok/i, 'TikTok'],
  [/Snapchat/i, 'Snapchat'],
  [/LinkedInApp/i, 'LinkedIn'],
  [/Twitter/i, 'X'],
];
/** Real browsers that are built on Android's in-app view and can carry its mark (Opera Mini, phone makers' own): never called an app. */
const BROWSERS = /OPR\/|OPiOS|PHX\/|Phoenix|MiuiBrowser|HeyTapBrowser|HuaweiBrowser|VivoBrowser|SamsungBrowser|UCBrowser|DuckDuckGo/i;
const META = new Set(['Instagram', 'Threads', 'Messenger', 'Facebook', 'WhatsApp']);

/** The app's own browser this page is open in, or null in Chrome, Safari and the rest, and in WMT's own icon. */
export function inAppBrowser(
  agent: string = typeof navigator === 'undefined' ? '' : navigator.userAgent,
  installed: boolean = typeof navigator !== 'undefined' && (navigator as { standalone?: boolean }).standalone === true,
): InAppBrowser | null {
  const phone = /Android/.test(agent) ? 'android' : /iPhone|iPad|iPod/.test(agent) ? 'iphone' : null;
  if (!phone || installed) return null;
  const app = APPS.find(([mark]) => mark.test(agent))?.[1] ?? null;
  // Android's own mark for a page inside an app; on an iPhone every real browser says "Safari".
  const unnamed = phone === 'android' ? /; wv\)/.test(agent) && !BROWSERS.test(agent) : /AppleWebKit/.test(agent) && !/Safari\//.test(agent);
  if (!app && !unnamed) return null;
  return { app, phone, canOpen: phone === 'android' || !app || !META.has(app) };
}

/** The same address, in Chrome (Android) or Safari (iPhone), instead of in the app it is open in. */
export function openOutside(address: string, phone: InAppBrowser['phone']): string {
  const rest = address.replace(/^https:\/\//, '');
  return phone === 'android'
    ? `intent://${rest}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(address)};end`
    : `x-safari-https://${rest}`;
}

/** The sign-in page's address, or the invite link she came with. The wish to join a season goes with it. */
export function signInAddress(invite: string | null, joining: boolean, origin = window.location.origin): string {
  if (invite) return `${origin}/invite/${encodeURIComponent(invite)}`;
  const friend = readFriendCode();
  return `${origin}/signin${joining ? `?join=2027${friend ? `&friend=${friend}` : ''}` : ''}`;
}

/** The Join form's address, with the friend's code: the other browser knows nothing of what was kept in this one. */
export function joinAddress(season: string, origin = window.location.origin): string {
  const friend = readFriendCode();
  return `${origin}/join/${season}${friend ? `?friend=${friend}` : ''}`;
}
