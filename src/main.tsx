import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { startInstallListener } from './app/installPrompt';
import { startMonitoring } from './lib/monitoring';
import { watchPolicy } from './lib/policyReports';
import { markMotion } from './lib/motion';
import { keepFriendCode } from './lib/friendCode';
import { isChunkError, nextBootRetry, reloadOnceForNewVersion, watchPreloadErrors } from './lib/newVersion';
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
    // The new version may still be going out: say so, and try again by itself a few more times.
    const wait = nextBootRetry();
    if (wait !== null) {
      appRoot.render(<BootNotice title="WMT is updating" lead="A new version is arriving. This takes a few seconds." busy />);
      window.setTimeout(() => window.location.reload(), wait);
      return;
    }
  }
  appRoot.render(<BootNotice title="WMT couldn't open" lead="Check your connection, then try again." />);
});

/** Shown before the app's own styles load, so it carries its own (Dawn colours). */
function BootNotice({ title, lead, busy = false }: { title: string; lead: string; busy?: boolean }) {
  return (
    <main style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: '2rem', background: '#f7f1e8', color: '#1f2328', fontFamily: 'system-ui, -apple-system, sans-serif', textAlign: 'center' }}>
      <div style={{ maxWidth: 320 }}>
        <h1 style={{ fontSize: '1.4rem', margin: '0 0 .5rem' }}>{title}</h1>
        <p role="status" style={{ margin: '0 0 1.25rem', color: '#555b63' }}>{busy ? `${lead} Refreshing by itself…` : lead}</p>
        <button type="button" onClick={() => window.location.reload()} style={{ font: 'inherit', fontWeight: 600, padding: '.75rem 1.5rem', borderRadius: 999, border: 0, background: '#171a20', color: '#fff' }}>
          Try again now
        </button>
      </div>
    </main>
  );
}
