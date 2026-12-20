import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { startInstallListener } from './app/installPrompt';
import { startMonitoring } from './lib/monitoring';
import { watchPolicy } from './lib/policyReports';
import { markMotion } from './lib/motion';
import { keepFriendCode } from './lib/friendCode';
import { isChunkError, reloadOnceForNewVersion } from './lib/newVersion';
import './styles/base.css';

// Listen before React renders: Chrome fires its install prompt only once.
startInstallListener();
// UI-MOTION: <html data-motion="on"> when the build has the motion switch on.
markMotion();
// INVITE-1: a friend's link (?friend=CODE) is kept for her first join, whichever page it opened.
keepFriendCode();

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

async function boot() {
  const Screen = landing
    ? (await import('./routes/website/Landing')).Landing
    : (await import('./App')).App;
  appRoot.render(<StrictMode><Screen /></StrictMode>);

  // Fade out the installed-app launch splash once the first screen has rendered.
  requestAnimationFrame(() => {
    const splash = document.getElementById('wmt-splash');
    if (!splash) return;
    splash.style.opacity = '0';
    window.setTimeout(() => splash.remove(), 250);
  });
}
void boot().catch(async (error: unknown) => {
  console.error('WMT could not start', error);
  // A phone holding an older version's page asks for files the new deploy removed. Fetch the
  // new version and reload once (not in a loop) before showing the error.
  if (isChunkError(error)) {
    try {
      const regs = (await navigator.serviceWorker?.getRegistrations()) ?? [];
      await Promise.all(regs.map((reg) => reg.update().catch(() => undefined)));
    } catch {
      // No service worker access: the reload alone still asks the host for the new page.
    }
    if (reloadOnceForNewVersion()) return;
  }
  appRoot.render(<main style={{ padding: '2rem' }}><h1>Something went wrong</h1>
    <button type="button" onClick={() => window.location.reload()}>Try again</button></main>);
});
