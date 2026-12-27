import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { startInstallListener } from './app/installPrompt';
import { startMonitoring } from './lib/monitoring';
import { watchPolicy } from './lib/policyReports';
import { markMotion } from './lib/motion';
import { keepFriendCode } from './lib/friendCode';
import { ignoreSecondTaps } from './lib/secondTap';
import { startFieldsInView } from './lib/fieldInViewStart';
import { askTodayStart } from './lib/startRead';
import { BOOT_FAILED_EVENT, isBrokenCopy, isChunkError } from './lib/newVersion';
import { keepMovedHere } from './lib/movedHere';
import './styles/base.css';

// Listen before React renders: Chrome fires its install prompt only once.
startInstallListener();
// UI-MOTION: <html data-motion="on"> when the build has the motion switch on.
markMotion();
// INVITE-1: a friend's link (?friend=CODE) is kept for her first join, whichever page it opened.
keepFriendCode();
// A double tap answered the sheet its first tap opened.
ignoreSecondTaps();
// FIELD-IN-VIEW: a field reached with the keyboard, or a line being typed, is never under the header or a pinned bar. The keeper
// loads on the first Tab or the first typing in a box (Reviewer, 24 Dec 17:11), so Today's first download doesn't carry it.
startFieldsInView();
// MOVED-HERE: sent on from an old address on wemovetomorrow.com. Off the address before the router reads it.
if (!/^(?:www\.)?wemovetomorrow\.com$/i.test(window.location.hostname)) keepMovedHere();

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');
const appRoot = createRoot(root);

// A first-time visitor needs only the public website. The member app, auth,
// query cache and offline update machinery load on the next document navigation.
// Installed or already-controlled clients keep the normal app router.
// MAIN-ADDRESS: wemovetomorrow.com holds only the pages people read (lib/mainAddress.ts). In its own file: the app never needs it.
const mainAddress = /^(?:www\.)?wemovetomorrow\.com$/i.test(window.location.hostname);
// On the main address / is always the light home page: on the first visits there the old app's worker is still in control (Claude 4, 24 Dec).
const landing = window.location.pathname === '/' && (mainAddress || (!navigator.serviceWorker?.controller
  && !window.matchMedia('(display-mode: standalone)').matches));
startMonitoring();
watchPolicy();

// TODAY-FAST: opened on Today, the day is asked for at once, and its code comes with the app's instead of after it. A failure here is met again, and
// handled, when the route itself asks for the file.
if (window.location.pathname === '/today' && !mainAddress) {
  askTodayStart();
  void import('./app/AppGate').catch(() => undefined);
  void import('./routes/tabs/Today').catch(() => undefined);
}

async function boot() {
  const gate = mainAddress ? (await import('./lib/mainGate')).mainGate() : 'here';
  if (!gate) return; // On its way to the app's address.
  const Screen = gate === 'moved'
    ? (await import('./routes/website/Moved')).Moved
    : landing
      ? (await import('./routes/website/Landing')).Landing
      : (await import('./App')).App;
  appRoot.render(<StrictMode><Screen /></StrictMode>);
}
// The launch splash and the recovery screen are index.html's: it takes them away once a screen is up.
void boot().catch((error: unknown) => {
  console.error('WMT could not start', error);
  window.dispatchEvent(new CustomEvent(BOOT_FAILED_EVENT, { detail: { update: isChunkError(error), broken: isBrokenCopy(error) } }));
});
