import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { startInstallListener } from './app/installPrompt';
import { startMonitoring } from './lib/monitoring';
import { watchPolicy } from './lib/policyReports';
import { markMotion } from './lib/motion';
import { keepFriendCode } from './lib/friendCode';
import { askTodayStart } from './lib/startRead';
import { BOOT_FAILED_EVENT, isChunkError, watchPreloadErrors } from './lib/newVersion';
import './styles/base.css';

// Listen before React renders: Chrome fires its install prompt only once.
startInstallListener();
// UI-MOTION: <html data-motion="on"> when the build has the motion switch on.
markMotion();
// INVITE-1: a friend's link (?friend=CODE) is kept for her first join, whichever page it opened.
keepFriendCode();
// A screen from an older version whose files are gone after a deploy: reload into the new one.
watchPreloadErrors();

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');
const appRoot = createRoot(root);

// A first-time visitor needs only the public website. The member app, auth,
// query cache and offline update machinery load on the next document navigation.
// Installed or already-controlled clients keep the normal app router.
const landing = window.location.pathname === '/' && !navigator.serviceWorker?.controller
  && !window.matchMedia('(display-mode: standalone)').matches;
startMonitoring();
watchPolicy();

// TODAY-FAST: opened on Today, the day is asked for at once, and its code comes with the app's instead of after it. A failure here is met again, and
// handled, when the route itself asks for the file.
if (window.location.pathname === '/today') {
  askTodayStart();
  void import('./app/AppGate').catch(() => undefined);
  void import('./routes/tabs/Today').catch(() => undefined);
}

async function boot() {
  const Screen = landing
    ? (await import('./routes/website/Landing')).Landing
    : (await import('./App')).App;
  appRoot.render(<StrictMode><Screen /></StrictMode>);
}
// The launch splash and the recovery screen are index.html's: it takes them away once a screen is up.
void boot().catch((error: unknown) => {
  console.error('WMT could not start', error);
  window.dispatchEvent(new CustomEvent(BOOT_FAILED_EVENT, { detail: { update: isChunkError(error) } }));
});
