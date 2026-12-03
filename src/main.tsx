import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startInstallListener } from './app/installPrompt';
import { startMonitoring } from './lib/monitoring';
import './styles/base.css';

// Error reporting first, so errors while starting up are caught too (F-08).
startMonitoring();

// Listen before React renders: Chrome fires its install prompt only once.
startInstallListener();

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Fade out the installed-app launch splash once the first screen has rendered.
requestAnimationFrame(() => {
  const splash = document.getElementById('wmt-splash');
  if (!splash) return;
  splash.style.opacity = '0';
  window.setTimeout(() => splash.remove(), 250);
});
